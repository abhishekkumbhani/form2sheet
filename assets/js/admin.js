/**
 * Form2Sheet — Modular Admin SPA Controller
 */
(function () {
	'use strict';

	const cfg = window.f2sAdmin || {};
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
		el.textContent = message;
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
		document.getElementById('f2s-modal-title').textContent = title;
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
		openModal(isEdit ? 'Edit OAuth 2.0 Credential' : 'Add OAuth 2.0 Credential', `
			<form id="f2s-oauth-form">
				<input type="hidden" id="f2s-cred-id" value="${esc(isEdit ? cred.id : '')}">
				<div class="f2s-field">
					<label class="f2s-label" for="f2s-cred-label">Credential Name</label>
					<input type="text" id="f2s-cred-label" class="f2s-input" value="${esc(isEdit ? cred.label : '')}" placeholder="e.g. Client Workspace App" required>
				</div>
				<div class="f2s-field">
					<label class="f2s-label" for="f2s-client-id">Google Client ID</label>
					<input type="text" id="f2s-client-id" class="f2s-input" value="${esc(isEdit ? cred.client_id : '')}" autocomplete="off" placeholder="123456789-xxxx.apps.googleusercontent.com" required>
				</div>
				<div class="f2s-field">
					<label class="f2s-label" for="f2s-client-secret">Google Client Secret</label>
					<input type="password" id="f2s-client-secret" class="f2s-input" value="${esc(isEdit ? cred.client_secret : '')}" autocomplete="new-password" placeholder="GOCSPX-xxxxxxxxxxxx" ${isEdit ? '' : 'required'}>
				</div>
				<div style="display:flex;justify-content:flex-end;gap:8px;">
					<button type="submit" class="f2s-btn f2s-btn-primary">${isEdit ? 'Update Credential' : 'Save Credential'}</button>
				</div>
			</form>
		`);
	}

	function renderHeaderOptionsCheckboxes(opts) {
		const o = opts || {};
		return `
			<div style="display:flex;gap:16px;flex-wrap:wrap;">
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="freeze_header" ${o.freeze_header ? 'checked' : ''}>
					<span>Freeze Header Row</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="bold_header" ${o.bold_header ? 'checked' : ''}>
					<span>Bold Header</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="header_bg" ${o.header_bg ? 'checked' : ''}>
					<span>Header Background Fill</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="auto_resize" ${o.auto_resize ? 'checked' : ''}>
					<span>Auto-Resize Columns</span>
				</label>
				<label class="f2s-checkbox-row" style="margin-bottom:0;">
					<input type="checkbox" class="f2s-hdr-opt" data-opt="insert_above" ${o.insert_above ? 'checked' : ''}>
					<span>Insert Above Existing Data</span>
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
				${includeInherit ? `<option value="" ${val === '' ? 'selected' : ''}>Use Global Setting</option>` : ''}
				${DATE_FORMAT_OPTIONS.map((o) => `<option value="${esc(o.value)}" ${val === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
				<option value="__custom__" ${isCustom ? 'selected' : ''}>Custom Format…</option>
			</select>
			<input type="text" id="${esc(id)}-custom" class="f2s-input f2s-date-fmt-custom ${isCustom ? '' : 'f2s-hidden'}" style="margin-top:6px;" value="${esc(isCustom ? val : '')}" placeholder="e.g. d/m/Y H:i or j M Y" aria-label="Custom PHP date format">
		`;
	}

	function openCustomHeaderModal(editIdx = null) {
		const isEdit = editIdx !== null && state.wizard.field_mapping[editIdx];
		const existingName = isEdit ? (state.wizard.field_mapping[editIdx].sheet_header || '') : '';
		openModal(isEdit ? 'Edit Sheet Header' : 'Add Custom Sheet Header', `
			<input type="hidden" id="f2s-custom-header-idx" value="${isEdit ? esc(editIdx) : ''}">
			<div class="f2s-field">
				<label class="f2s-label" for="f2s-custom-header-name">Header Name</label>
				<input type="text" id="f2s-custom-header-name" class="f2s-input" value="${esc(existingName)}" placeholder="e.g. Lead Source or utm_campaign">
				<p class="f2s-help">Letters (A-Z), numbers (0-9), spaces, dashes (-), and underscores (_) are allowed.</p>
			</div>
			<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-confirm-custom-header">${isEdit ? 'Update Header in Google Sheet' : 'Add Header to Google Sheet'}</button>
		`);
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

		openModal('Welcome to Form2Sheet — Choose Active Form Plugins', `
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
				<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-save-onboarding">Save &amp; Continue</button>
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
			el.innerHTML = loadingCardHtml('Loading dashboard…');
			return;
		}

		const s = d.stats;
		const enabledModules = getEnabledModules();
		const noModulesWarning = enabledModules.length === 0
			? `<div class="f2s-alert f2s-alert-warning">
				<div>
					<strong>No form plugin modules enabled:</strong> Enable Gravity Forms, Fluent Forms, or Contact Form 7 in Modules to start syncing.
					<div style="margin-top:8px;"><button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" data-goto="modules">Configure Modules</button></div>
				</div>
			</div>`
			: '';

		const oauthWarning = !d.oauth_config.is_configured || d.accounts.length === 0
			? `<div class="f2s-alert f2s-alert-info">
				<div>
					<strong>Get started in 2 minutes:</strong> Connect your Google account in Settings, then launch the Setup Wizard to map any form to Google Sheets.
					<div style="margin-top:8px;">
						<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" data-goto="settings">Configure Google OAuth</button>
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
						<div class="f2s-kpi-label">Total Synced Rows</div>
						<div class="f2s-kpi-value">${esc(s.total_synced.toLocaleString())}</div>
						<div class="f2s-kpi-meta">${esc(s.total_pending)} pending in queue</div>
					</div>
					<span class="f2s-badge f2s-badge-success">Live</span>
				</div>
				<div class="f2s-kpi-card">
					<div>
						<div class="f2s-kpi-label">Active Integrations</div>
						<div class="f2s-kpi-value">${esc(s.active_feeds)}</div>
						<div class="f2s-kpi-meta">${esc(s.total_feeds)} total configured</div>
					</div>
					<span class="f2s-badge f2s-badge-info">${esc(enabledModules.length)} Module(s)</span>
				</div>
				<div class="f2s-kpi-card">
					<div>
						<div class="f2s-kpi-label">Sync Success Rate</div>
						<div class="f2s-kpi-value">${esc(s.success_rate)}%</div>
						<div class="f2s-kpi-meta">${esc(s.total_failed)} failed deliveries</div>
					</div>
					<span class="f2s-badge ${s.total_failed > 0 ? 'f2s-badge-warning' : 'f2s-badge-success'}">${s.total_failed > 0 ? 'Attention' : 'Healthy'}</span>
				</div>
				<div class="f2s-kpi-card">
					<div>
						<div class="f2s-kpi-label">Google Accounts</div>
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
							<h2 class="f2s-card-title">14-Day Sync Activity</h2>
							<p class="f2s-card-sub">Daily synced vs. failed entries across all enabled form plugins</p>
						</div>
					</div>
					<div class="f2s-chart-box">
						${buildActivityChartSvg(d.activity_series)}
					</div>
				</div>

				<div class="f2s-card">
					<div class="f2s-card-header">
						<div>
							<h2 class="f2s-card-title">Available Forms</h2>
							<p class="f2s-card-sub">${esc((d.forms_summary || []).length)} forms across active modules</p>
						</div>
						<button type="button" class="f2s-btn f2s-btn-sm" data-goto="modules">Modules</button>
					</div>
					${renderFormsSummaryList(d.forms_summary || [])}
				</div>
			</div>

			<div class="f2s-card">
				<div class="f2s-card-header">
					<div>
						<h2 class="f2s-card-title">Recent Sync Activity</h2>
						<p class="f2s-card-sub">Latest real-time &amp; background queue events</p>
					</div>
					${isLogsTabEnabled() ? `<button type="button" class="f2s-btn f2s-btn-sm" data-goto="logs">View All Logs</button>` : ''}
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
					<title>${esc(p.item.label)}: ${esc(p.item.synced)} synced, ${esc(p.item.failed)} failed</title>
					${showLabel ? `<text x="${p.x.toFixed(1)}" y="${height - 7}" text-anchor="middle" font-size="10.5" fill="#64748b">${esc(p.item.label)}</text>` : ''}
					<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.item.synced > 0 ? 4 : 2.5}" fill="${p.item.synced > 0 ? '#059669' : '#cbd5e1'}" stroke="#ffffff" stroke-width="1.5"/>
					${p.item.failed > 0 ? `<circle cx="${fp.x.toFixed(1)}" cy="${fp.y.toFixed(1)}" r="3.5" fill="#ef4444" stroke="#ffffff" stroke-width="1.5"/>` : ''}
				</g>
			`;
		}).join('');

		return `
			<svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;" role="img" aria-label="14-day sync activity chart">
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
			return `<p class="f2s-help">No active forms found in enabled modules.</p>`;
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
							: `<button type="button" class="f2s-btn f2s-btn-xs f2s-connect-form-btn" data-source="${esc(f.source)}" data-form-id="${esc(f.id)}">Connect</button>`}
					</div>
				`).join('')}
			</div>
		`;
	}

	function renderRecentLogsTable(logs) {
		if (!logs || !logs.length) {
			return `<div class="f2s-empty" style="padding:20px;"><p style="margin:0;">No sync events recorded yet.</p></div>`;
		}
		return `
			<div class="f2s-table-wrap">
				<table class="f2s-table">
					<thead>
						<tr>
							<th>Status</th>
							<th>Integration</th>
							<th>Entry</th>
							<th>Sheet Row</th>
							<th>Message</th>
							<th>Time</th>
						</tr>
					</thead>
					<tbody>
						${logs.map((l) => `
							<tr>
								<td><span class="f2s-badge f2s-badge-${l.status === 'synced' ? 'success' : (l.status === 'failed' ? 'danger' : 'warning')}">${esc(l.status)}</span></td>
								<td><strong>${esc(l.feed_name || 'Feed #' + l.feed_id)}</strong></td>
								<td>#${esc(l.entry_id)}</td>
								<td>${l.row_number > 0 ? 'Row ' + esc(l.row_number) : '—'}</td>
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
			el.innerHTML = loadingCardHtml('Loading integrations…');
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
						<h3>No Form Integrations Yet</h3>
						<p>Connect any Gravity Form or Fluent Form to Google Sheets in under 60 seconds using our guided wizard.</p>
						<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-start-first-wizard">Launch Setup Wizard</button>
					</div>
				</div>
			`;
			return;
		}

		if (filterFormId && !feeds.length) {
			el.innerHTML = `
				<div class="f2s-card">
					<div class="f2s-empty">
						<h3>No Integrations for Form #${esc(filterFormId)}</h3>
						<p>This form does not have a Google Sheets integration yet.</p>
						<div style="display:inline-flex;gap:8px;flex-wrap:wrap;justify-content:center;">
							<button type="button" class="f2s-btn" id="f2s-clear-feed-filter">Show All Integrations (${esc(allFeeds.length)})</button>
							<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-new-feed-btn">+ New Integration</button>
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
						<h2 class="f2s-card-title">Form Integrations (${esc(feeds.length)})</h2>
						<p class="f2s-card-sub">${filterFormId ? `Filtered to Form #${esc(filterFormId)} · ` : ''}Manage active form-to-Google-Sheets mappings</p>
					</div>
					${filterFormId ? `<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-clear-feed-filter">Show All (${esc(allFeeds.length)})</button>` : ''}
				</div>
				<div class="f2s-table-wrap is-actions-wrap">
					<table class="f2s-table">
						<thead>
							<tr>
								<th>Active</th>
								<th>Integration Name</th>
								<th>Source Form</th>
								<th>Configuration</th>
								<th>Last Sync</th>
								<th style="text-align:right;">Actions</th>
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
			const entryLabel = `${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}`;
			const fullSheetTitle = f.spreadsheet_name || 'Google Sheet';
			const shortSheetTitle = fullSheetTitle.length > 20 ? `${fullSheetTitle.slice(0, 20)}…` : fullSheetTitle;
			return `
								<tr>
									<td>
										<label class="f2s-switch" aria-label="Toggle ${esc(f.name)}">
											<input type="checkbox" class="f2s-toggle-feed" data-id="${esc(f.id)}" ${f.is_active ? 'checked' : ''}>
											<span class="f2s-slider"></span>
										</label>
									</td>
									<td>
										<strong>${esc(f.name)}</strong>
										<div style="font-size:12px;color:#64748b;">${esc((f.field_mapping || []).filter((m) => m.source_key).length)} columns mapped</div>
									</td>
									<td>
										<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px;line-height:1.35;">
											<span style="display:inline-flex;align-items:center;color:#64748b;font-size:12px;font-weight:600;line-height:1.35;">#${esc(f.form_id)}</span>
											${f.form_edit_url
												? `<a href="${esc(f.form_edit_url)}" target="_blank" rel="noopener noreferrer" class="f2s-sheet-link" title="Open form in ${esc(f.source_label || f.source_plugin)}"><span>${esc(f.form_title)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
												: `<strong>${esc(f.form_title)}</strong>`}
										</div>
										<div class="f2s-config-meta">
											<span style="color:#64748b;font-weight:500;">${esc(f.source_label || f.source_plugin)}</span>
											<span class="f2s-meta-sep">•</span>
											${f.form_entries_url
												? `<a href="${esc(f.form_entries_url)}" target="_blank" rel="noopener noreferrer" class="f2s-sheet-link" style="font-size:12px;" title="View entries for ${esc(f.form_title)}">${esc(entryLabel)}</a>`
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
											<span>${f.account_email ? esc(f.account_email) : '<span style="color:#dc2626;font-weight:600;">Disconnected</span>'}</span>
											<span class="f2s-meta-sep">•</span>
											<span class="f2s-config-popover-wrap">
												<button type="button" class="f2s-config-toggle" aria-expanded="false">Config ▾</button>
												<div class="f2s-config-drawer f2s-hidden" role="dialog" aria-label="Integration configuration">
													<div class="f2s-config-drawer-row">
														<span class="f2s-config-drawer-label">Sync Mode</span>
														<span class="f2s-config-drawer-val">${esc(syncLabel)}</span>
													</div>
													<div class="f2s-config-drawer-row">
														<span class="f2s-config-drawer-label">Duplicates</span>
														<span class="f2s-config-drawer-val" style="${fSettings.duplicate_mode && fSettings.duplicate_mode !== 'allow' ? 'color:#b45309;' : ''}">${esc(dupLabel)}</span>
													</div>
													<div class="f2s-config-drawer-row">
														<span class="f2s-config-drawer-label">Conditional Logic</span>
														<span class="f2s-config-drawer-val" style="${logicActive ? 'color:#047857;' : ''}">${logicActive ? `Active (${esc(logicRules)})` : 'Off'}</span>
													</div>
												</div>
											</span>
										</div>
									</td>
									<td>
										${f.last_synced_at
					? `<span class="f2s-badge f2s-badge-success">${esc(f.last_synced_display || f.last_synced_at)}</span>`
					: `<span class="f2s-badge f2s-badge-neutral">Never</span>`}
									</td>
									<td style="text-align:right;">
										<div style="display:inline-flex;gap:6px;align-items:center;">
											<button type="button" class="f2s-btn f2s-btn-sm f2s-edit-feed" data-id="${esc(f.id)}">Edit</button>
											<button type="button" class="f2s-btn f2s-btn-sm f2s-manual-sync" data-id="${esc(f.id)}">Sync Entries</button>
											<div class="f2s-dropdown">
												<button type="button" class="f2s-btn f2s-btn-sm f2s-dropdown-toggle" aria-expanded="false" aria-label="More actions">⋯</button>
												<div class="f2s-dropdown-menu">
													<button type="button" class="f2s-dropdown-item f2s-freeze-header" data-id="${esc(f.id)}">Add &amp; Freeze Header Row</button>
													<button type="button" class="f2s-dropdown-item f2s-test-feed" data-id="${esc(f.id)}">Send Test Row</button>
													<button type="button" class="f2s-dropdown-item is-danger f2s-delete-feed" data-id="${esc(f.id)}">Delete Integration</button>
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
			el.innerHTML = loadingCardHtml('Loading workspace…');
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
				el.innerHTML = loadingCardHtml('Loading forms…');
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
						<h2 class="f2s-card-title" style="margin:0;">Choose a Google Account</h2>
						<p class="f2s-card-sub">Select which Google account owns or has edit access to your target spreadsheet.</p>
					</div>
					${accounts.length > 0 && oauthReady
						? `<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-add-account">+ Add Google Account</button>`
						: `<button type="button" class="f2s-btn f2s-btn-sm" data-goto="settings">+ Add Google Account</button>`}
				</div>
				${accounts.length === 0
					? `<div class="f2s-alert f2s-alert-warning">
						<div>
							<strong>No Google account connected yet.</strong> Configure your OAuth credentials and sign in with Google first.
							<div style="margin-top:8px;">
								<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" data-goto="settings">Connect Google Account</button>
							</div>
						</div>
					</div>`
					: `<div class="f2s-choice-grid" role="radiogroup" aria-label="Google Accounts">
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
						<h2 class="f2s-card-title" style="margin:0;">Select Form Plugin &amp; Form</h2>
						<p class="f2s-card-sub">Choose which form plugin and form will sync automatically to Google Sheets.</p>
					</div>
					<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-refresh-forms" ${w.loadingForms ? 'disabled' : ''}>
						${w.loadingForms ? `<span class="f2s-spinner" aria-hidden="true"></span><span>Refreshing…</span>` : `<span>Refresh Forms</span>`}
					</button>
				</div>
				${enabledModules.length === 0
					? `<div class="f2s-alert f2s-alert-warning"><div><strong>No active form modules enabled.</strong> Enable Gravity Forms, Fluent Forms, or Contact Form 7 in the Modules tab first. <button type="button" class="f2s-btn f2s-btn-sm" data-goto="modules" style="margin-left:8px;">Open Modules</button></div></div>`
					: `
					<div class="f2s-grid-equal" style="margin-bottom:14px;">
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-wiz-source">Form Plugin</label>
							<select id="f2s-wiz-source" class="f2s-select">
								${enabledModules.map((m) => `<option value="${esc(m.slug)}" ${w.source_plugin === m.slug ? 'selected' : ''}>${esc(m.label)} (${esc(m.form_count)} ${Number(m.form_count) === 1 ? 'form' : 'forms'})</option>`).join('')}
							</select>
						</div>
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-wiz-name">Integration Name <span style="font-weight:400;color:#64748b;">(Optional)</span></label>
							<input type="text" id="f2s-wiz-name" class="f2s-input" value="${esc(w.name)}" placeholder="e.g. Contact Form → Leads CRM">
						</div>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-form" style="display:flex;align-items:center;gap:8px;">
							<span>Select Form</span>
							${w.loadingForms ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;color:#059669;"><span class="f2s-spinner" aria-hidden="true"></span>Refreshing forms…</span>` : ''}
						</label>
						<select id="f2s-wiz-form" class="f2s-select" ${w.loadingForms ? 'disabled' : ''}>
							${w.loadingForms
								? `<option value="">Loading forms…</option>`
								: `<option value="">— Select a Form —</option>${formsList.map((f) => `<option value="${esc(f.id)}" ${Number(w.form_id) === Number(f.id) ? 'selected' : ''}>${esc(f.title)} (${esc(f.field_count)} fields · ${esc(f.entry_count)} entries)</option>`).join('')}`}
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
						<h2 class="f2s-card-title" style="margin:0;">Select Spreadsheet &amp; Worksheet</h2>
						<p class="f2s-card-sub">Pick an existing Google Sheet or create a new one.</p>
					</div>
					<div style="display:flex;gap:8px;align-items:center;">
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-refresh-sheets" ${w.loadingSpreadsheets ? 'disabled' : ''}>
							${w.loadingSpreadsheets ? `<span class="f2s-spinner" aria-hidden="true"></span><span>Refreshing…</span>` : `<span>Refresh</span>`}
						</button>
						<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" id="f2s-wiz-create-sheet-btn">+ New Spreadsheet</button>
					</div>
				</div>
				<div style="display:flex;gap:8px;margin-bottom:16px;">
					<input type="text" id="f2s-wiz-sheet-search" class="f2s-input" value="${esc(w.sheetSearch || '')}" aria-label="Search Google Drive spreadsheets" placeholder="Search Google Drive spreadsheets by name…">
					<button type="button" class="f2s-btn" id="f2s-wiz-load-sheets" style="white-space:nowrap;">Search</button>
				</div>
				<div class="f2s-grid-equal">
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-spreadsheet" style="display:flex;align-items:center;gap:8px;">
							<span>Spreadsheet</span>
							${w.loadingSpreadsheets ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;color:#059669;"><span class="f2s-spinner" aria-hidden="true"></span>Loading sheets…</span>` : ''}
						</label>
						<div style="display:flex;gap:8px;align-items:center;">
							<select id="f2s-wiz-spreadsheet" class="f2s-select" style="flex:1;min-width:0;" ${w.loadingSpreadsheets ? 'disabled' : ''}>
								${w.loadingSpreadsheets
									? `<option value="">Loading spreadsheets…</option>`
									: `<option value="">— Select Spreadsheet —</option>${w.spreadsheets.map((sp) => `<option value="${esc(sp.id)}" data-name="${esc(sp.name)}" ${w.spreadsheet_id === sp.id ? 'selected' : ''}>${esc(sp.name)}</option>`).join('')}`}
							</select>
							${step3SheetUrl ? `<a href="${esc(step3SheetUrl)}" target="_blank" rel="noopener noreferrer" class="f2s-btn f2s-btn-sm" id="f2s-wiz-open-sheet" title="Open selected Google Sheet in a new tab" style="white-space:nowrap;flex-shrink:0;">Open Sheet ↗</a>` : ''}
						</div>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-worksheet" style="display:flex;align-items:center;gap:8px;">
							<span>Worksheet (Tab)</span>
							${w.loadingWorksheets ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;color:#059669;"><span class="f2s-spinner" aria-hidden="true"></span>Loading tabs…</span>` : ''}
						</label>
						<select id="f2s-wiz-worksheet" class="f2s-select" ${w.loadingWorksheets || !w.spreadsheet_id ? 'disabled' : ''}>
							${w.loadingWorksheets
								? `<option value="">Loading worksheet tabs…</option>`
								: `<option value="">— Select Worksheet —</option>${w.worksheets.map((ws) => `<option value="${esc(ws.title)}" ${w.sheet_name === ws.title ? 'selected' : ''}>${esc(ws.title)}</option>`).join('')}`}
						</select>
					</div>
				</div>
				${w.spreadsheet_id && w.sheet_name
					? `<div style="margin-top:14px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
						<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
							<div>
								<strong style="font-size:13.5px;color:#0f172a;">Header Row Options (Optional)</strong>
								<div style="font-size:12px;color:#64748b;">Write form field labels to Row 1 with your chosen formatting.</div>
							</div>
							<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-step3-freeze-header">Add &amp; Format Header Row</button>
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
						<h2 class="f2s-card-title" style="margin:0;">Column Mapping</h2>
						<span class="f2s-badge f2s-badge-success">${esc(mappedCount)} / ${esc(w.field_mapping.length)} mapped</span>
					</div>
					<div style="display:flex;gap:8px;flex-wrap:wrap;">
						${sheetTabUrl ? `<a href="${esc(sheetTabUrl)}" target="_blank" rel="noopener noreferrer" class="f2s-btn f2s-btn-sm">Open Google Sheet</a>` : ''}
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-add-custom-header">+ Add Custom Header</button>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-auto-headers">Add &amp; Freeze Header Row</button>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-detect-fields">Detect Form Fields</button>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-redetect">Re-Detect Columns</button>
					</div>
				</div>
				<div style="margin-bottom:14px;padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
					<span style="font-size:12px;font-weight:600;color:#475569;">Header Row Format:</span>
					${renderHeaderOptionsCheckboxes(w.headerOptions)}
				</div>
				${w.verificationError ? `
					<div class="f2s-alert f2s-alert-error" role="alert" style="margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
						<div>
							<strong>Google Sheet Configuration Changed</strong>
							<p style="margin:4px 0 0;">${esc(w.verificationError.message)}</p>
						</div>
						<div style="display:flex;gap:8px;flex-shrink:0;">
							${w.verificationError.step === 2 ? `<button type="button" class="f2s-btn f2s-btn-sm f2s-wiz-goto-step" data-step="2">Go to Step 2 (Source Form)</button>` : ''}
							${w.verificationError.step === 3 ? `<button type="button" class="f2s-btn f2s-btn-sm f2s-wiz-goto-step" data-step="3">Go to Step 3 (Sheet &amp; Tab)</button>` : ''}
							${w.verificationError.step === 4 ? `<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-redetect-inline">Re-Detect Columns</button>` : ''}
						</div>
					</div>
				` : ''}
				${w.field_mapping.length === 0
					? `<div class="f2s-alert f2s-alert-info">
						<div>
							<strong>Row 1 is empty in "${esc(w.sheet_name)}".</strong> Click <strong>Add &amp; Freeze Header Row</strong> above to populate column headers from your form automatically.
						</div>
					</div>`
					: `<div class="f2s-table-wrap">
						<table class="f2s-table">
							<thead>
								<tr>
									<th style="width:120px;">Order / Col</th>
									<th style="width:260px;">Sheet Header</th>
									<th>Form Field / Value</th>
								</tr>
							</thead>
							<tbody>
								${w.field_mapping.map((m, idx) => `
									<tr>
										<td>
											<div style="display:flex;align-items:center;gap:4px;">
												<button type="button" class="f2s-btn f2s-btn-xs f2s-col-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move left" aria-label="Move column ${esc(m.column)} up">↑</button>
												<button type="button" class="f2s-btn f2s-btn-xs f2s-col-down" data-idx="${idx}" ${idx === w.field_mapping.length - 1 ? 'disabled' : ''} title="Move right" aria-label="Move column ${esc(m.column)} down">↓</button>
												<span class="f2s-badge f2s-badge-neutral">${esc(m.column)}</span>
											</div>
										</td>
										<td>
											<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
												<strong>${esc(m.sheet_header || '(Empty Header)')}</strong>
												<div style="display:inline-flex;gap:4px;flex-shrink:0;">
													<button type="button" class="f2s-btn f2s-btn-xs f2s-edit-header" data-idx="${idx}" title="Rename header in Google Sheet" aria-label="Edit header ${esc(m.column)}">Edit</button>
													<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-xs f2s-del-header" data-idx="${idx}" title="Delete column from Google Sheet" aria-label="Delete column ${esc(m.column)}">×</button>
												</div>
											</div>
										</td>
										<td>
											<select id="f2s-map-source-${idx}" name="f2s_map_source[${idx}]" class="f2s-select f2s-map-source" data-idx="${idx}" aria-label="Map column ${esc(m.column)}">
												<option value="">— Do Not Map —</option>
												${w.form_fields.map((ff) => `<option value="${esc(ff.key)}" ${m.source_key === ff.key ? 'selected' : ''}>${esc(ff.label)}</option>`).join('')}
											</select>
											<input type="text" id="f2s-map-custom-${idx}" name="f2s_map_custom[${idx}]" class="f2s-input f2s-map-custom ${m.source_key === 'custom_value' ? '' : 'f2s-hidden'}" style="margin-top:6px;" data-idx="${idx}" value="${esc(m.custom_value || '')}" aria-label="Custom value for column ${esc(m.column)}" placeholder="e.g. Lead #{entry_id} from {form_title}">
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
				<h2 class="f2s-card-title" style="margin-bottom:4px;">Review Rules &amp; Activate</h2>
				<p class="f2s-card-sub" style="margin-bottom:16px;">Configure duplicate prevention, date formatting, conditional logic, and activate real-time sync.</p>

				<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:18px;padding:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
					<div><div style="font-size:11.5px;color:#64748b;">Source Plugin</div><strong>${esc(sourceLabel)}</strong></div>
					<div><div style="font-size:11.5px;color:#64748b;">Form</div><strong>${esc(w.form_title || ('Form #' + w.form_id))}</strong></div>
					<div><div style="font-size:11.5px;color:#64748b;">Spreadsheet &amp; Tab</div><strong>${esc(w.spreadsheet_name)} (${esc(w.sheet_name)})</strong></div>
					<div><div style="font-size:11.5px;color:#64748b;">Mapped Columns</div><strong>${esc(mappedCount)}</strong></div>
				</div>

				<div class="f2s-grid-equal">
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-dup-mode">Duplicate Prevention</label>
						<select id="f2s-wiz-dup-mode" class="f2s-select">
							<option value="allow" ${w.settings.duplicate_mode === 'allow' ? 'selected' : ''}>Allow All Submissions (Append Row)</option>
							<option value="skip" ${w.settings.duplicate_mode === 'skip' ? 'selected' : ''}>Skip Duplicate Rows</option>
							<option value="update" ${w.settings.duplicate_mode === 'update' ? 'selected' : ''}>Update Existing Row</option>
						</select>
					</div>
					<div class="f2s-field ${w.settings.duplicate_mode === 'allow' ? 'f2s-hidden' : ''}" id="f2s-wiz-dup-col-wrap">
						<label class="f2s-label" for="f2s-wiz-dup-col">Unique Key Column</label>
						<select id="f2s-wiz-dup-col" class="f2s-select">
							${w.field_mapping.map((m, i) => `<option value="${i}" ${Number(w.settings.duplicate_column_index) === i ? 'selected' : ''}>${esc(m.column)} — ${esc(m.sheet_header || m.source_key || 'Column')}</option>`).join('')}
						</select>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-sync-mode">Sync Mode</label>
						<select id="f2s-wiz-sync-mode" class="f2s-select">
							<option value="inherit" ${w.settings.sync_mode === 'inherit' ? 'selected' : ''}>Use Global Setting</option>
							<option value="realtime" ${w.settings.sync_mode === 'realtime' ? 'selected' : ''}>Real-Time (Instant)</option>
							<option value="background" ${w.settings.sync_mode === 'background' ? 'selected' : ''}>Background Queue (WP-Cron)</option>
						</select>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-wiz-date-fmt">Date Format Override (Optional)</label>
						${renderDateFormatSelect('f2s-wiz-date-fmt', w.settings.date_format || '', true)}
					</div>
				</div>

				<details class="f2s-accordion" open>
					<summary>
						<span>Conditional Logic Rules</span>
						<span class="f2s-badge ${w.conditional_logic.enabled ? 'f2s-badge-info' : 'f2s-badge-neutral'}">${w.conditional_logic.enabled ? 'Enabled' : 'Disabled'}</span>
					</summary>
					<div class="f2s-accordion-body">
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-wiz-cond-enabled" ${w.conditional_logic.enabled ? 'checked' : ''}>
							<span>Enable conditional logic (only sync when rules match)</span>
						</label>
						${w.conditional_logic.enabled ? `
							<div style="margin-bottom:10px;">
								<label class="f2s-label" for="f2s-wiz-cond-type">Match Type</label>
								<select id="f2s-wiz-cond-type" class="f2s-select" style="max-width:220px;">
									<option value="all" ${w.conditional_logic.logic_type !== 'any' ? 'selected' : ''}>Match ALL rules</option>
									<option value="any" ${w.conditional_logic.logic_type === 'any' ? 'selected' : ''}>Match ANY rule</option>
								</select>
							</div>
							${(w.conditional_logic.rules || []).map((rule, rIdx) => `
								<div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
									<select class="f2s-select f2s-cond-field" data-ridx="${rIdx}" style="flex:1;min-width:160px;" aria-label="Rule field">
										<option value="">— Field —</option>
										${w.form_fields.filter((ff) => ff.group === 'form' || ff.group === 'form_sub').map((ff) => `<option value="${esc(ff.key)}" ${rule.field_id === ff.key ? 'selected' : ''}>${esc(ff.label)}</option>`).join('')}
									</select>
									<select class="f2s-select f2s-cond-op" data-ridx="${rIdx}" style="width:150px;" aria-label="Rule operator">
										<option value="is" ${rule.operator === 'is' ? 'selected' : ''}>is</option>
										<option value="isnot" ${rule.operator === 'isnot' ? 'selected' : ''}>is not</option>
										<option value="contains" ${rule.operator === 'contains' ? 'selected' : ''}>contains</option>
										<option value="starts_with" ${rule.operator === 'starts_with' ? 'selected' : ''}>starts with</option>
										<option value="ends_with" ${rule.operator === 'ends_with' ? 'selected' : ''}>ends with</option>
									</select>
									<input type="text" class="f2s-input f2s-cond-val" data-ridx="${rIdx}" value="${esc(rule.value || '')}" placeholder="Value" style="flex:1;min-width:140px;" aria-label="Rule value">
									<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm f2s-cond-del" data-ridx="${rIdx}">Remove</button>
								</div>
							`).join('')}
							<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-wiz-add-rule">+ Add Rule</button>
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
						${w.step > 1 ? `<button type="button" class="f2s-btn" id="f2s-wiz-prev">← Back</button>` : ''}
						${w.id > 0 ? `<button type="button" class="f2s-btn" id="f2s-wiz-cancel-edit">Cancel Edit</button>` : ''}
					</div>
					<div style="display:flex;gap:8px;align-items:center;">
						${w.step === 4 && w.orderChanged ? `<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-wiz-apply-order" ${w.stepBusy ? 'disabled' : ''}>Sync Column Order to Sheet</button>` : ''}
						${w.step < 5
							? `<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-wiz-next" ${(w.stepBusy || (w.step === 4 && w.orderChanged)) ? 'disabled' : ''} ${w.step === 4 && w.orderChanged ? 'title="Sync column order to Google Sheet first"' : ''}>${w.stepBusy ? `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>${esc(w.stepBusyLabel || 'Processing…')}</span>` : 'Continue →'}</button>`
							: `<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-wiz-save">Save &amp; Activate Integration</button>`}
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
			nextBtn.textContent = 'Continue →';
		}
	}

	/* ======================================================================
	   TAB 4: Modules
	   ====================================================================== */
	function renderModules() {
		const el = document.getElementById('f2s-panel-modules');
		if (!state.dashboard) {
			el.innerHTML = loadingCardHtml('Loading modules…');
			return;
		}
		const modules = state.dashboard.modules || [];

		el.innerHTML = `
			<div class="f2s-card">
				<div class="f2s-card-header">
					<div>
						<h2 class="f2s-card-title">Form Plugin Modules</h2>
						<p class="f2s-card-sub">Only enabled modules load their hooks and admin assets, keeping your site fast and conflict-free.</p>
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
											? `<label class="f2s-switch" aria-label="Enable ${esc(m.label)}">
												<input type="checkbox" class="f2s-module-toggle" value="${esc(m.slug)}" ${m.enabled ? 'checked' : ''}>
												<span class="f2s-slider"></span>
											</label>`
											: `<span class="f2s-badge f2s-badge-warning">Not Installed</span>`)}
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
		el.innerHTML = loadingCardHtml('Loading sync logs…');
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
						<p class="f2s-card-sub">Inspect delivery status, row numbers, and retry failed submissions</p>
					</div>
					<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
						<select id="f2s-log-status-filter" class="f2s-select" style="width:auto;" aria-label="Filter by status">
							<option value="all" ${l.status === 'all' ? 'selected' : ''}>All Statuses</option>
							<option value="synced" ${l.status === 'synced' ? 'selected' : ''}>Synced</option>
							<option value="failed" ${l.status === 'failed' ? 'selected' : ''}>Failed</option>
							<option value="pending" ${l.status === 'pending' ? 'selected' : ''}>Pending</option>
							<option value="skipped" ${l.status === 'skipped' ? 'selected' : ''}>Skipped</option>
						</select>
						<select id="f2s-log-feed-filter" class="f2s-select" style="width:auto;" aria-label="Filter by integration">
							<option value="0">All Integrations</option>
							${feeds.map((f) => `<option value="${esc(f.id)}" ${Number(l.feedId) === Number(f.id) ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
						</select>
						<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-bulk-retry-btn">Retry Failed</button>
						<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm" id="f2s-clear-logs-btn">Clear Logs</button>
					</div>
				</div>
				${!l.items.length
					? `<div class="f2s-empty"><p style="margin:0;">No sync logs match your current filters.</p></div>`
					: `<div class="f2s-table-wrap">
						<table class="f2s-table">
							<thead>
								<tr>
									<th>Status</th>
									<th>Source</th>
									<th>Integration</th>
									<th>Entry</th>
									<th>Row</th>
									<th>Message</th>
									<th>Time</th>
									<th style="text-align:right;">Action</th>
								</tr>
							</thead>
							<tbody>
								${l.items.map((item) => `
									<tr>
										<td><span class="f2s-badge f2s-badge-${item.status === 'synced' ? 'success' : (item.status === 'failed' ? 'danger' : 'warning')}">${esc(item.status)}</span></td>
										<td><span class="f2s-badge f2s-badge-neutral">${esc(item.source_plugin || 'gravityforms')}</span></td>
										<td><strong>${esc(item.feed_name || ('Feed #' + item.feed_id))}</strong></td>
										<td>#${esc(item.entry_id)}</td>
										<td>${item.row_number > 0 ? 'Row ' + esc(item.row_number) : '—'}</td>
										<td style="max-width:300px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${esc(item.response_message)}">${esc(item.response_message)}</td>
										<td>${esc(item.duration_ms)} ms</td>
										<td style="text-align:right;">
											${item.status !== 'synced'
												? `<button type="button" class="f2s-btn f2s-btn-xs f2s-retry-log" data-id="${esc(item.id)}">Retry</button>`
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
							<button type="button" class="f2s-btn f2s-btn-sm f2s-log-page" data-page="${l.page - 1}" ${l.page <= 1 ? 'disabled' : ''}>Previous</button>
							<button type="button" class="f2s-btn f2s-btn-sm f2s-log-page" data-page="${l.page + 1}" ${l.page >= l.totalPages ? 'disabled' : ''}>Next</button>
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
			el.innerHTML = loadingCardHtml('Loading settings…');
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
							<p class="f2s-card-sub">Add one or multiple Google Cloud OAuth 2.0 Web App credentials and connect accounts under each.</p>
						</div>
						<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
							<a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" class="f2s-btn f2s-btn-sm">
								<span>Google Cloud Console</span>
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
							</a>
							<button type="button" class="f2s-btn f2s-btn-sm" data-goto="docs">Setup Docs</button>
							${creds.length > 0 ? `<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm" id="f2s-add-cred-btn">+ Add Credential</button>` : ''}
						</div>
					</div>

					<div class="f2s-field">
						<label class="f2s-label" for="f2s-js-origin">Authorized JavaScript Origin</label>
						<div style="display:flex;gap:8px;">
							<input type="text" id="f2s-js-origin" class="f2s-input" value="${esc(oauth.js_origin || '')}" readonly>
							<button type="button" class="f2s-btn" id="f2s-copy-origin">Copy</button>
						</div>
					</div>

					<div class="f2s-field">
						<label class="f2s-label" for="f2s-redirect-uri">Authorized Redirect URI</label>
						<div style="display:flex;gap:8px;">
							<input type="text" id="f2s-redirect-uri" class="f2s-input" value="${esc(oauth.redirect_uri)}" readonly>
							<button type="button" class="f2s-btn" id="f2s-copy-redirect">Copy</button>
						</div>
					</div>

					${creds.length === 0
						? `<form id="f2s-oauth-form">
							<input type="hidden" id="f2s-cred-id" value="">
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-cred-label">Credential Name</label>
								<input type="text" id="f2s-cred-label" class="f2s-input" placeholder="e.g. Main Workspace App" value="Default Google Cloud App">
							</div>
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-client-id">Google Client ID</label>
								<input type="text" id="f2s-client-id" class="f2s-input" autocomplete="off" placeholder="123456789-xxxx.apps.googleusercontent.com" required>
							</div>
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-client-secret">Google Client Secret</label>
								<input type="password" id="f2s-client-secret" class="f2s-input" autocomplete="new-password" placeholder="GOCSPX-xxxxxxxxxxxx" required>
							</div>
							<button type="submit" class="f2s-btn f2s-btn-primary">Save Credential</button>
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
												? linkedAccounts.map((acc) => `<span class="f2s-badge f2s-badge-info" title="${esc(acc.display_name || acc.email)}">Connected: ${esc(acc.email)}</span>`).join('')
												: `<span class="f2s-badge f2s-badge-neutral">No account connected</span>`}
										</div>
									</div>
									<div style="display:flex;gap:6px;flex-wrap:wrap;">
										<button type="button" class="f2s-btn f2s-btn-primary f2s-btn-sm f2s-connect-cred-btn" data-cred-id="${esc(c.id)}" ${c.is_configured ? '' : 'disabled'}>+ Connect Account</button>
										<button type="button" class="f2s-btn f2s-btn-sm f2s-edit-cred-btn" data-cred-id="${esc(c.id)}">Edit</button>
										<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm f2s-delete-cred-btn" data-cred-id="${esc(c.id)}">Delete</button>
									</div>
								</div>`;
							}).join('')}
						</div>`}

					<hr style="margin:22px 0;border:none;border-top:1px solid #e2e8f0;">
					<h3 class="f2s-card-title" style="margin:0 0 12px;">Connected Google Accounts (${esc(d.accounts.length)})</h3>
					${d.accounts.length === 0
						? `<p class="f2s-help">No accounts connected yet. Click <strong>+ Connect Account</strong> on any credential above to authorize a Google account.</p>`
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
								<button type="button" class="f2s-btn f2s-btn-danger f2s-btn-sm f2s-disconnect-account" data-id="${esc(acc.id)}">Disconnect</button>
							</div>
						`).join('')}
				</div>

				<div class="f2s-card">
					<h2 class="f2s-card-title" style="margin-bottom:6px;">General Sync Preferences</h2>
					<p class="f2s-card-sub" style="margin-bottom:16px;">Global defaults for sync timing, date formatting, UI visibility, and cleanup.</p>

					<form id="f2s-general-form">
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-gen-sync-mode">Default Sync Mode</label>
							<select id="f2s-gen-sync-mode" class="f2s-select">
								<option value="realtime" ${gen.sync_mode !== 'background' ? 'selected' : ''}>Real-Time (Sync immediately on submission)</option>
								<option value="background" ${gen.sync_mode === 'background' ? 'selected' : ''}>Background Queue (Async via WP-Cron)</option>
							</select>
						</div>
						<div class="f2s-grid-equal">
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-gen-date-fmt">Submission Date Format</label>
								${renderDateFormatSelect('f2s-gen-date-fmt', gen.date_format || 'd/m/Y h:i:s A', false)}
							</div>
							<div class="f2s-field">
								<label class="f2s-label" for="f2s-gen-retries">Max Retry Attempts</label>
								<input type="number" id="f2s-gen-retries" class="f2s-input" min="0" max="10" value="${esc(gen.max_retries ?? 3)}">
							</div>
						</div>
						<div class="f2s-field">
							<label class="f2s-label" for="f2s-gen-retention">Log Retention (Days)</label>
							<input type="number" id="f2s-gen-retention" class="f2s-input" min="1" max="365" value="${esc(gen.log_retention_days ?? 30)}">
						</div>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-show-forms-col" ${(gen.show_forms_column !== undefined ? Number(gen.show_forms_column) === 1 : (gen.show_gf_column === undefined || Number(gen.show_gf_column) === 1)) ? 'checked' : ''}>
							<span>Show "Google Sheets" status badge column on Form Plugin lists (Gravity Forms, Fluent Forms, Contact Form 7, etc.)</span>
						</label>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-show-logs-tab" ${gen.show_sync_logs_tab === undefined || Number(gen.show_sync_logs_tab) === 1 ? 'checked' : ''}>
							<span>Show Sync Logs tab in navigation</span>
						</label>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-debug" ${Number(gen.debug_mode) === 1 ? 'checked' : ''}>
							<span>Enable debug logging</span>
						</label>
						<label class="f2s-checkbox-row">
							<input type="checkbox" id="f2s-gen-uninstall" ${Number(gen.delete_on_uninstall) === 1 ? 'checked' : ''}>
							<span>Remove all plugin tables &amp; settings on uninstall</span>
						</label>
						<button type="submit" class="f2s-btn f2s-btn-primary" style="margin-top:8px;">Save Settings</button>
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
				a: 'Google requires the Authorized Redirect URI in Google Cloud Console to match character-for-character with your WordPress admin callback URL. Open <strong>Form2Sheet → Settings</strong>, click <strong>Copy</strong> on the <strong>Authorized Redirect URI</strong> field (<code>?page=form2sheet&amp;f2s_oauth_callback=1</code>), and paste it into your Google Cloud OAuth 2.0 Web Client under <em>Authorized redirect URIs</em>. Also ensure your site domain is added under <em>Authorized JavaScript origins</em>.',
			},
			{
				cat: 'oauth',
				q: 'Can I add multiple Google OAuth 2.0 Credentials and multiple Google Accounts?',
				a: 'Yes. In <strong>Settings → Google Cloud OAuth 2.0 Credentials</strong>, click <strong>+ Add Credential</strong> to store multiple Google Cloud apps (for example, different client workspaces). Each connected Google account remembers which credential created it and refreshes its token using that same credential.',
			},
			{
				cat: 'oauth',
				q: 'What if my Google Cloud app is in "Testing" mode and tokens expire after 7 days?',
				a: 'Google Cloud OAuth apps in <em>Testing</em> status expire refresh tokens every 7 days. In Google Cloud Console → <strong>OAuth consent screen</strong>, either click <strong>Publish App</strong> (recommended for your own workspace/users) or keep your Google accounts listed as Test Users and reconnect if prompted with <code>invalid_grant</code>.',
			},
			{
				cat: 'oauth',
				q: 'Why do I see "Google Sheets API has not been used in project" or 403 Permission Denied?',
				a: 'Both the <strong>Google Sheets API</strong> and <strong>Google Drive API</strong> must be enabled in your Google Cloud Console project. Drive API is required to list your spreadsheets, and Sheets API is required to read/write rows and format headers.',
			},
			{
				cat: 'mapping',
				q: 'What is the difference between "Detect Form Fields" and "Re-Detect Columns" in Step 4?',
				a: '<strong>Detect Form Fields</strong> refreshes the field list from your Gravity Form or Fluent Form (great if you just added or renamed a field in another tab) and remaps columns accordingly. <strong>Re-Detect Columns</strong> fetches the live Row 1 headers from Google Sheets and re-runs auto-mapping.',
			},
			{
				cat: 'mapping',
				q: 'How do Custom Headers and Custom Value Templates work?',
				a: 'Click <strong>+ Add Custom Header</strong> in Step 4 to create a new column in Row 1 (letters, numbers, spaces, dashes <code>-</code>, and underscores <code>_</code> are allowed). You can map it to any form field or choose <strong>Custom Value / Merge Template</strong> to combine static text and merge tags like <code>Lead #{entry_id} - {form_title}</code>.',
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
				a: 'In both <strong>Settings → Submission Date Format</strong> and <strong>Step 5 → Date Format Override</strong>, choose a preset (e.g. <code>d/m/Y h:i:s A</code>, <code>Y-m-d H:i:s</code>) or select <strong>Custom Format…</strong> to enter any PHP date format string. Form2Sheet translates it to Google Sheets number formatting automatically.',
			},
			{
				cat: 'sync',
				q: 'Can I use Gravity Forms, Fluent Forms, and Contact Form 7 together, or connect one form to multiple sheets?',
				a: 'Yes! Enable any installed form plugin in the <strong>Modules</strong> tab (auto-saves on toggle). You can create multiple integrations for the same form, routing submissions to different spreadsheets, tabs, or Google accounts, each with its own conditional logic.',
			},
			{
				cat: 'sync',
				q: 'What is the difference between Real-Time Sync and Background (WP-Cron) Sync?',
				a: '<strong>Real-Time Sync</strong> sends the row immediately during form submission (ideal for instant notifications and immediate Sync Log feedback). <strong>Background (WP-Cron)</strong> queues the entry in <code>wp_f2s_logs</code> and processes it asynchronously so heavy forms return faster to visitors.',
			},
			{
				cat: 'sync',
				q: 'How do I open the exact Google Sheet tab or form entries from Integrations?',
				a: 'In <strong>Integrations</strong>, clicking the truncated Google Sheet name in the <strong>Configuration</strong> column opens that exact worksheet tab directly (<code>#gid=...</code>). Clicking the form name opens the form editor, and clicking the entry count opens the entries list for that form.',
			},
			{
				cat: 'sync',
				q: 'Where do I see if a specific form is connected inside Gravity Forms, Fluent Forms, or Contact Form 7?',
				a: 'Form2Sheet adds a compact <strong>Sheet Integration</strong> column (140px max width) showing <strong>Connected</strong> or <strong>Not Connected</strong> on Gravity Forms, Fluent Forms, and Contact Form 7 form lists. Clicking <strong>Connected</strong> jumps straight to that form’s integration; clicking <strong>Not Connected</strong> opens the Integrations tab. You can toggle this column on or off in <strong>Settings</strong>.',
			},
			{
				cat: 'duplicates',
				q: 'How does Duplicate Prevention work on live submissions?',
				a: 'In Step 5, choose <strong>Skip Duplicate</strong> or <strong>Update Existing Row (Upsert)</strong> and pick a <strong>Match Column</strong> (such as Email or Entry ID). Before appending, Form2Sheet scans that column in Google Sheets and either skips or updates the matching row.',
			},
			{
				cat: 'duplicates',
				q: 'How does Manual Backfill Sync avoid creating duplicate rows?',
				a: 'Click <strong>Sync Entries</strong> on any integration in the Integrations table and pick from 4 modes: <strong>Skip Already Synced Entries</strong> (fast Sync Logs check, recommended), <strong>Skip Duplicates Matching a Specific Column</strong>, <strong>Update Existing Rows (Upsert)</strong>, or <strong>Sync All Entries</strong>.',
			},
			{
				cat: 'duplicates',
				q: 'Why is the Retry button only shown on failed or skipped logs?',
				a: 'Already-synced rows are excluded from single-row <strong>Retry</strong> so you do not accidentally duplicate rows in Google Sheets. Use <strong>Retry</strong> or <strong>Retry Failed</strong> to re-run failed entries cleanly.',
			},
			{
				cat: 'security',
				q: 'How are my Google Client Secrets and OAuth Tokens stored?',
				a: 'All Client Secrets, Access Tokens, and Refresh Tokens are encrypted at rest using <strong>AES-256-CBC + HMAC-SHA256</strong> with CSPRNG <code>random_bytes()</code> IVs and WordPress salt-derived keys. OAuth credentials are stored with <code>autoload = false</code>, masked in AJAX responses, and never exposed to frontend visitors or unauthenticated endpoints.',
			},
			{
				cat: 'security',
				q: 'Does Form2Sheet protect against Google Sheets formula injection?',
				a: 'Yes. Values starting with <code>=</code>, <code>@</code>, tabs, carriage returns, or non-numeric <code>+</code> / <code>-</code> formulas are automatically neutralized with a leading apostrophe (while preserving valid international phone numbers like <code>+1 555-1234</code>).',
			},
			{
				cat: 'security',
				q: 'Does Form2Sheet slow down my public website or conflict with themes?',
				a: 'No. Form2Sheet loads <strong>zero CSS and zero JavaScript</strong> on the public frontend, only boots modules you have enabled and installed, and scopes all admin styles strictly inside <code>.f2s-app</code>.',
			},
			{
				cat: 'security',
				q: 'What happens when I uninstall Form2Sheet?',
				a: 'By default, <strong>Remove all plugin tables &amp; settings on uninstall</strong> is <em>unchecked</em> in Settings so accidental deletion preserves your integrations and logs. Check that option before deleting the plugin if you want a complete wipe.',
			},
		];

		el.innerHTML = `
			<div class="f2s-docs-layout">
				<aside class="f2s-docs-toc" aria-label="Documentation sections">
					<div class="f2s-docs-toc-title">On This Page</div>
					<a href="#f2s-doc-overview" class="f2s-docs-toc-link is-active">1. How Form2Sheet Works</a>
					<a href="#f2s-doc-oauth" class="f2s-docs-toc-link">2. Google OAuth 2.0 Setup</a>
					<a href="#f2s-doc-modules" class="f2s-docs-toc-link">3. Modules &amp; Form Plugins</a>
					<a href="#f2s-doc-wizard" class="f2s-docs-toc-link">4. Setup Wizard (5 Steps)</a>
					<a href="#f2s-doc-dashboard" class="f2s-docs-toc-link">5. Dashboard &amp; Analytics</a>
					<a href="#f2s-doc-integrations" class="f2s-docs-toc-link">6. Integrations &amp; Backfill</a>
					<a href="#f2s-doc-logs" class="f2s-docs-toc-link">7. Sync Logs &amp; Retries</a>
					<a href="#f2s-doc-settings" class="f2s-docs-toc-link">8. Settings &amp; Security</a>
					<a href="#f2s-doc-faq" class="f2s-docs-toc-link">9. Searchable FAQs (${faqs.length})</a>
				</aside>

				<article>
					<section id="f2s-doc-overview" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">1</span> How Form2Sheet Works</h2>
						<p><strong>Form2Sheet</strong> is a modular WordPress plugin that syncs form submissions from <strong>Gravity Forms</strong>, <strong>Fluent Forms</strong>, <strong>Contact Form 7</strong>, and upcoming form builders directly into <strong>Google Sheets</strong> in real time or asynchronously via WP-Cron.</p>
						<div class="f2s-doc-diagram">
							<svg viewBox="0 0 760 110" style="width:100%;height:auto;display:block;" role="img" aria-label="4-step workflow: Modules, Google OAuth, Setup Wizard, Live Sync">
								<rect x="6" y="16" width="166" height="78" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
								<text x="89" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#059669">STEP 1</text>
								<text x="89" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">Enable Modules</text>
								<text x="89" y="82" text-anchor="middle" font-size="11" fill="#64748b">GF / Fluent / CF7</text>

								<rect x="200" y="16" width="166" height="78" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
								<text x="283" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#059669">STEP 2</text>
								<text x="283" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">Google OAuth</text>
								<text x="283" y="82" text-anchor="middle" font-size="11" fill="#64748b">Connect 1+ Accounts</text>

								<rect x="394" y="16" width="166" height="78" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
								<text x="477" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#059669">STEP 3</text>
								<text x="477" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">Setup Wizard</text>
								<text x="477" y="82" text-anchor="middle" font-size="11" fill="#64748b">Map &amp; Format Headers</text>

								<rect x="588" y="16" width="166" height="78" rx="10" fill="#ecfdf5" stroke="#059669" stroke-width="1.5"/>
								<text x="671" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#047857">STEP 4</text>
								<text x="671" y="65" text-anchor="middle" font-size="13" font-weight="700" fill="#065f46">Live Auto-Sync</text>
								<text x="671" y="82" text-anchor="middle" font-size="11" fill="#047857">Instant Rows + Logs</text>
							</svg>
						</div>
						<div class="f2s-doc-grid">
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">Fast</span> Zero Frontend Bloat</div>
								<p>No CSS or JS is loaded on public pages. Only active, installed form modules register hooks.</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">Secure</span> Encrypted Credentials</div>
								<p>AES-256-CBC + HMAC-SHA256 token encryption, strict capability checks, and spreadsheet formula-injection protection.</p>
							</div>
						</div>
					</section>

					<section id="f2s-doc-oauth" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">2</span> Google OAuth 2.0 Setup</h2>
						<p>Connect one or more Google Cloud OAuth 2.0 Web Clients in <strong>Settings</strong> before authorizing your Google accounts:</p>
						<ol class="f2s-doc-list">
							<li>Open the <strong>Google Cloud Console</strong> (quick link available in <strong>Settings</strong>) and create or select a project.</li>
							<li>Go to <strong>APIs &amp; Services → Library</strong> and enable both <strong>Google Sheets API</strong> and <strong>Google Drive API</strong>.</li>
							<li>Configure your <strong>OAuth consent screen</strong> (External or Internal) and publish the app or add your Google accounts as Test Users.</li>
							<li>Go to <strong>Credentials → Create Credentials → OAuth client ID → Web application</strong>.</li>
							<li>Copy the <strong>Authorized JavaScript Origin</strong> (your site domain) and <strong>Authorized Redirect URI</strong> (<code>?page=form2sheet&amp;f2s_oauth_callback=1</code>) from <strong>Form2Sheet → Settings</strong> and paste them into Google Cloud.</li>
							<li>Click <strong>+ Add Credential</strong> in Form2Sheet Settings, enter a label, Client ID, and Client Secret, then click <strong>Connect Account</strong>.</li>
						</ol>
						<div class="f2s-doc-callout">
							<strong>Multi-Credential Support:</strong> You can store multiple OAuth 2.0 Credentials and connect multiple Google accounts. Each account tracks the credential it used so token refreshes never conflict.
						</div>
					</section>

					<section id="f2s-doc-modules" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">3</span> Modules &amp; Supported Form Plugins</h2>
						<p>Visit the <strong>Modules</strong> tab to manage which form integrations are active on your site:</p>
						<ul class="f2s-doc-list">
							<li><strong>Instant Auto-Save:</strong> Toggling any installed module saves immediately with a confirmation toast (no extra Save button needed).</li>
							<li><strong>Active Now:</strong> <strong>Gravity Forms</strong>, <strong>Fluent Forms</strong>, and <strong>Contact Form 7</strong> (full shortcode tag &amp; piped-value mapping, special mail tags, conditional logic, and form list status badges).</li>
							<li><strong>Roadmap:</strong> WPForms, Ninja Forms, Formidable Forms, Forminator, Elementor Forms, WS Form, Everest Forms, JetFormBuilder, and MetForm.</li>
							<li><strong>Forms List Status Column:</strong> Enabled modules automatically show a compact <strong>Sheet Integration</strong> column (<code>Connected</code> / <code>Not Connected</code>) on their WordPress Forms list screen.</li>
						</ul>
					</section>

					<section id="f2s-doc-wizard" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">4</span> Setup Wizard (5-Step Guide)</h2>
						<p>Click <strong>Setup Wizard</strong> or <strong>+ New Integration</strong> to connect a form to Google Sheets in 5 guided steps:</p>
						<div class="f2s-doc-grid">
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">Step 1</span> Google Account</div>
								<p>Choose an already connected Google account or click <strong>+ Add Google Account</strong> to authorize a new one (redirects to Settings if no OAuth credential is saved yet).</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">Step 2</span> Source &amp; Form</div>
								<p>Pick your enabled Form Plugin and Form, give the integration an optional custom name, and use <strong>Refresh</strong> if you just created a new form.</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">Step 3</span> Sheet &amp; Tab</div>
								<p>Select an existing Google Spreadsheet or click <strong>+ Create Spreadsheet</strong>, choose a worksheet tab, and set <strong>Header Row Options</strong> (Freeze Header Row, Bold Header, Header Background Fill, Auto-Resize Columns, Insert Above Existing Data).</p>
							</div>
							<div class="f2s-doc-step">
								<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">Step 4</span> Column Mapping</div>
								<p>Auto-map columns, reorder with <code>↑</code>/<code>↓</code> + <strong>Sync Order to Sheet</strong>, use <strong>+ Add Custom Header</strong> (supports spaces, letters, numbers, <code>-</code>, <code>_</code>), edit/delete headers, run <strong>Detect Form Fields</strong> or <strong>Re-Detect Columns</strong>, and open the exact tab via <strong>Open Google Sheet</strong>.</p>
							</div>
						</div>
						<div class="f2s-doc-step" style="margin-top:4px;">
							<div class="f2s-doc-step-title"><span class="f2s-doc-step-tag">Step 5</span> Review Rules &amp; Activate</div>
							<p>Configure <strong>Sync Mode</strong> (Global / Real-Time / Background), <strong>Duplicate Prevention</strong> (Allow / Skip / Update by Match Column), <strong>Value Input Option</strong> (<code>USER_ENTERED</code> vs <code>RAW</code>), <strong>Date Format Override</strong> (presets or Custom Format), and optional <strong>Conditional Logic Rules</strong> (<code>Match ALL</code> or <code>Match ANY</code>).</p>
						</div>
						<div class="f2s-doc-callout">
							<strong>Live Safety Check:</strong> Clicking <strong>Continue →</strong> on Step 4 verifies live against Google Sheets that your form, spreadsheet, tab, and Row 1 headers have not changed externally before you reach Step 5.
						</div>
					</section>

					<section id="f2s-doc-dashboard" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">5</span> Dashboard &amp; Analytics</h2>
						<p>The <strong>Dashboard</strong> gives you an instant operational overview:</p>
						<ul class="f2s-doc-list">
							<li><strong>KPI Cards:</strong> Total Synced Entries, Failed Syncs, Active Integrations, and Overall Success Rate.</li>
							<li><strong>14-Day Sync Activity Chart:</strong> Interactive SVG bar chart comparing daily synced vs. failed deliveries over the last 14 days.</li>
							<li><strong>Available Forms &amp; Entries Card:</strong> Lists every active form across enabled plugins with its total entry count and quick connect/manage status.</li>
							<li><strong>Recent Sync Activity:</strong> Live feed of the latest 8 sync events with status pills and row numbers.</li>
						</ul>
					</section>

					<section id="f2s-doc-integrations" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">6</span> Integrations &amp; Manual Backfill</h2>
						<p>Manage all form-to-sheet mappings from the <strong>Integrations</strong> tab:</p>
						<ul class="f2s-doc-list">
							<li><strong>Source Form Column:</strong> Displays <code>#ID</code> + clickable form title (opens the form editor), plugin source label, and clickable entry count (opens the form’s entries page).</li>
							<li><strong>Configuration Column:</strong> Shows a truncated Google Sheet link (20-char display, full name on hover) that opens the exact tab (<code>#gid=...</code>), connected account email, and a <strong>Config ▾</strong> popover for Sync Mode, Duplicates, and Logic rules.</li>
							<li><strong>Actions Column:</strong> Pause/activate switch, <strong>Edit</strong>, <strong>Sync Entries</strong> (Manual Backfill modal with <em>Skip Already Synced</em>, <em>Skip Duplicates by Column</em>, <em>Update Existing Rows</em>, or <em>Sync All</em>), and a <code>⋯</code> menu for <strong>Add &amp; Freeze Header Row</strong>, <strong>Send Test Row</strong>, and <strong>Delete Integration</strong>.</li>
						</ul>
					</section>

					<section id="f2s-doc-logs" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">7</span> Sync Logs &amp; Retries</h2>
						<p>Track every real-time, background, and manual sync attempt in the <strong>Sync Logs</strong> tab:</p>
						<ul class="f2s-doc-list">
							<li><strong>Filter &amp; Paginate:</strong> Filter by status (<code>Synced</code>, <code>Failed</code>, <code>Pending</code>, <code>Skipped</code>) or by specific integration, with 25 rows per page and execution latency in milliseconds.</li>
							<li><strong>Smart Retries:</strong> Failed and skipped entries display a <strong>Retry</strong> button (hidden for already-synced rows to prevent duplicates), plus a bulk <strong>Retry Failed</strong> button and <strong>Clear Logs</strong> action.</li>
							<li><strong>Optional Visibility:</strong> You can hide the Sync Logs tab from <strong>Settings</strong> while still recording logs cleanly in the background.</li>
						</ul>
					</section>

					<section id="f2s-doc-settings" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">8</span> Settings &amp; Security</h2>
						<p>Configure global defaults and review built-in security protections in <strong>Settings</strong>:</p>
						<ul class="f2s-doc-list">
							<li><strong>Global Defaults:</strong> Default Sync Mode, Submission Date Format (presets + Custom Format), Max Auto-Retries (WP-Cron), and Log Retention Days.</li>
							<li><strong>Admin UI Toggles:</strong> Show/hide the <code>Sheet Integration</code> column on form lists, show/hide the <code>Sync Logs</code> tab, enable Debug Mode, and opt-in to <em>Remove all plugin tables &amp; settings on uninstall</em> (unchecked by default).</li>
							<li><strong>Security Architecture:</strong> AES-256-CBC + HMAC-SHA256 encryption at rest, non-autoloaded OAuth credentials, <code>manage_options</code> + nonce checks on every AJAX endpoint, prepared SQL queries, and automatic formula-injection neutralization.</li>
						</ul>
					</section>

					<section id="f2s-doc-faq" class="f2s-doc-card">
						<h2><span class="f2s-doc-num">9</span> Frequently Asked Questions</h2>
						<p>Search by keyword or filter by topic to find quick answers and troubleshooting steps.</p>

						<div class="f2s-faq-toolbar">
							<div class="f2s-faq-search-wrap">
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
								<input type="search" id="f2s-faq-search" class="f2s-faq-search-input" placeholder="Search FAQs (e.g. redirect_uri, duplicate, backfill, cron, custom header, security)…" aria-label="Search Frequently Asked Questions">
							</div>
							<div class="f2s-faq-cats">
								<div class="f2s-faq-cat-list" role="group" aria-label="Filter FAQs by category">
									<button type="button" class="f2s-faq-cat is-active" data-cat="all">All</button>
									<button type="button" class="f2s-faq-cat" data-cat="oauth">OAuth &amp; Setup</button>
									<button type="button" class="f2s-faq-cat" data-cat="mapping">Mapping &amp; Headers</button>
									<button type="button" class="f2s-faq-cat" data-cat="sync">Sync &amp; Modules</button>
									<button type="button" class="f2s-faq-cat" data-cat="duplicates">Duplicates &amp; Backfill</button>
									<button type="button" class="f2s-faq-cat" data-cat="security">Security &amp; Uninstall</button>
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
							<h3>No matching FAQs found</h3>
							<p>Try a different keyword or clear the search filter.</p>
							<button type="button" class="f2s-btn f2s-btn-sm" id="f2s-faq-reset">Reset Search</button>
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
			if (countEl) countEl.textContent = `Showing ${visible} of ${items.length} questions`;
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
					b.textContent = 'Config ▾';
				});
				if (drawer && !wasOpen) {
					drawer.classList.remove('f2s-hidden');
					configToggle.setAttribute('aria-expanded', 'true');
					configToggle.textContent = 'Config ▴';
				}
				return;
			}
			if (!e.target.closest('.f2s-config-popover-wrap')) {
				document.querySelectorAll('.f2s-config-drawer').forEach((d) => d.classList.add('f2s-hidden'));
				document.querySelectorAll('.f2s-config-toggle').forEach((b) => {
					b.setAttribute('aria-expanded', 'false');
					b.textContent = 'Config ▾';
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
				if (!confirm('Delete this OAuth credential? Existing accounts connected with it may fail to refresh tokens.')) return;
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
					openModal('Choose OAuth Credential', `
						<p style="margin-top:0;color:#475569;font-size:13.5px;">Select which Google Cloud OAuth 2.0 Credential to use for this account:</p>
						<div style="display:flex;flex-direction:column;gap:8px;">
							${creds.map((c) => `
								<button type="button" class="f2s-btn f2s-connect-cred-btn" data-cred-id="${esc(c.id)}" style="justify-content:space-between;">
									<span><strong>${esc(c.label)}</strong></span>
									<span style="font-size:11.5px;color:#64748b;">Connect →</span>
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
					? mappedCols.map((m) => `<option value="${esc(m.column_index)}">Column ${esc(m.column)} — ${esc(m.sheet_header || m.source_key)}</option>`).join('')
					: '<option value="0">Column A (First Column)</option>';

				openModal('Manual Backfill Sync', `
					<p style="margin-top:0;color:#475569;font-size:13.5px;">Choose how existing entries should be synced to Google Sheets to prevent duplicates.</p>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-backfill-mode">Sync Mode</label>
						<select id="f2s-backfill-mode" class="f2s-select">
							<option value="skip_synced" selected>Skip Already Synced Entries (Recommended — Fast)</option>
							<option value="dedupe_skip">Skip Duplicates Matching a Specific Column (ID / Name / Email)</option>
							<option value="dedupe_update">Update Existing Rows Matching a Specific Column (Upsert)</option>
							<option value="all">Sync All Entries (Allow Duplicates)</option>
						</select>
					</div>
					<div class="f2s-field f2s-hidden" id="f2s-backfill-col-wrap">
						<label class="f2s-label" for="f2s-backfill-col">Match Column in Google Sheet</label>
						<select id="f2s-backfill-col" class="f2s-select">${colOptions}</select>
						<span class="f2s-help">Rows with matching values in this column will be skipped or updated.</span>
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-backfill-limit">Batch Size (1–50)</label>
						<input type="number" id="f2s-backfill-limit" class="f2s-input" value="20" min="1" max="50">
					</div>
					<div id="f2s-backfill-progress" class="f2s-help" style="margin-bottom:10px;"></div>
					<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-run-backfill" data-id="${esc(fid)}">Start Manual Sync</button>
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
						runBackfillBtn.textContent = `Syncing… (${totalProcessed})`;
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
							progressEl.textContent = total
								? `Processed ${Math.min(offset, total)} of ${total} entries (${totalSynced} synced, ${totalSkipped} skipped, ${totalFailed} failed)…`
								: `Processed ${totalProcessed} entries (${totalSynced} synced, ${totalSkipped} skipped, ${totalFailed} failed)…`;
						}
						if (processed < limit || processed === 0 || (total > 0 && offset >= total)) {
							break;
						}
					}
					toast(`Manual sync complete: ${totalSynced} synced, ${totalSkipped} skipped, ${totalFailed} failed.`, totalFailed > 0 && totalSynced === 0 ? 'error' : 'success');
					closeModal();
					refreshDashboard();
				} catch (err) {
					toast(err.message, 'error');
					runBackfillBtn.disabled = false;
					runBackfillBtn.textContent = 'Start Manual Sync';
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
					toast('Forms refreshed.', 'success');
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
				toast('Spreadsheets and worksheets refreshed.', 'success');
				return;
			}

			if (e.target.closest('#f2s-wiz-create-sheet-btn')) {
				openModal('Create New Google Spreadsheet', `
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-new-sheet-title">Spreadsheet Title</label>
						<input type="text" id="f2s-new-sheet-title" class="f2s-input" placeholder="e.g. Website Leads 2026">
					</div>
					<div class="f2s-field">
						<label class="f2s-label" for="f2s-new-tab-title">Initial Worksheet Name</label>
						<input type="text" id="f2s-new-tab-title" class="f2s-input" value="Submissions">
					</div>
					<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-confirm-create-sheet">Create Spreadsheet</button>
				`);
				return;
			}

			if (e.target.closest('#f2s-confirm-create-sheet')) {
				const btn = document.getElementById('f2s-confirm-create-sheet');
				const title = document.getElementById('f2s-new-sheet-title').value.trim();
				const tab = document.getElementById('f2s-new-tab-title').value.trim() || 'Submissions';
				if (!title) {
					toast('Please enter a Spreadsheet Title.', 'error');
					return;
				}
				if (btn) {
					btn.disabled = true;
					btn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>Creating Spreadsheet…</span>`;
				}
				try {
					const res = await api('f2s_create_spreadsheet', { account_id: state.wizard.account_id, title, sheet_name: tab });
					state.wizard.spreadsheets.unshift(res.spreadsheet);
					state.wizard.spreadsheet_id = res.spreadsheet.id;
					state.wizard.spreadsheet_name = res.spreadsheet.name;
					state.wizard.worksheets = [{ title: tab }];
					state.wizard.sheet_name = tab;
					closeModal();
					toast('Spreadsheet created!', 'success');
					renderWizard();
				} catch (err) {
					toast(err.message, 'error');
					if (btn) {
						btn.disabled = false;
						btn.textContent = 'Create Spreadsheet';
					}
				}
				return;
			}

			const headerActionBtn = e.target.closest('#f2s-wiz-auto-headers, #f2s-wiz-step3-freeze-header');
			if (headerActionBtn) {
				const origHtml = headerActionBtn.innerHTML;
				headerActionBtn.disabled = true;
				headerActionBtn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span><span>Setting Headers…</span>`;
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
				if (!confirm(`Delete column ${item.column} ("${item.sheet_header || 'Empty'}") from Google Sheet? This will permanently remove that column from the sheet.`)) return;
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
					return toast('Custom Header Name may contain only letters, numbers, spaces, dashes (-), and underscores (_).', 'error');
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
						btn.textContent = isEdit ? 'Update Header in Google Sheet' : 'Add Header to Google Sheet';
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
					btn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span><span>Detecting Fields…</span>`;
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
					toast('Form fields detected and mapping updated.', 'success');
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
					btn.innerHTML = `<span class="f2s-spinner" aria-hidden="true"></span><span>Detecting…</span>`;
				}
				setWizardNextBusy(true, 'Detecting columns…');
				try {
					state.wizard.verificationError = null;
					await loadWizardColumns();
					setWizardNextBusy(false);
					renderWizard();
					toast('Columns re-detected.', 'success');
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
					btn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>Syncing Order…</span>`;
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
						btn.textContent = 'Sync Column Order to Sheet';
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
					toast(`${moduleName} ${toggleModule.checked ? 'enabled' : 'disabled'} successfully.`, 'success');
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
					toast(toggleFeed.checked ? 'Integration enabled.' : 'Integration paused.', 'info');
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
			if (!w.account_id) return toast('Please select a Google account.', 'error');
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
			if (!newSource || !newFormId) return toast('Please select a form plugin and form.', 'error');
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
			if (!w.spreadsheet_id || !w.sheet_name) return toast('Please select a Spreadsheet and Worksheet.', 'error');
			const nextBtn = document.getElementById('f2s-wiz-next');
			if (nextBtn) {
				nextBtn.disabled = true;
				nextBtn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>Loading columns…</span>`;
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
					nextBtn.textContent = 'Continue →';
				}
			}
			return;
		}
		if (w.step === 4) {
			const nextBtn = document.getElementById('f2s-wiz-next');
			if (nextBtn) {
				nextBtn.disabled = true;
				nextBtn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>Verifying Sheet…</span>`;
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
					nextBtn.textContent = 'Continue →';
				}
			}
		}
	}

	async function handleWizardSave() {
		const btn = document.getElementById('f2s-wiz-save');
		if (btn) {
			btn.disabled = true;
			btn.innerHTML = `<span class="f2s-spinner" style="border-color:rgba(255,255,255,0.35);border-top-color:#fff;" aria-hidden="true"></span><span>Saving…</span>`;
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
				btn.textContent = 'Save & Activate Integration';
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
			toast('Unable to copy automatically. Please copy manually.', 'error');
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
		if (Number(cfg.oauthSuccess) === 1) toast('Google account connected successfully!', 'success');
		if (cfg.oauthError) toast(`OAuth Error: ${cfg.oauthError}`, 'error');
		switchTab(state.activeTab);
		refreshDashboard();
	});
})();
