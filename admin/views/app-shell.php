<?php
/**
 * Form2Sheet — Modern Modular SaaS Admin Workspace Shell.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$f2s_gen_settings  = get_option( 'f2s_general_settings', array() );
$f2s_show_logs_tab = ! isset( $f2s_gen_settings['show_sync_logs_tab'] ) || ! empty( $f2s_gen_settings['show_sync_logs_tab'] );
?>
<div class="wrap f2s-wrap">
	<h1 class="screen-reader-text"><?php esc_html_e( 'Form2Sheet', 'form2sheet' ); ?></h1>
	<hr class="wp-header-end">
	<div id="f2s-app" class="f2s-app">
		<!-- Top SaaS Header -->
		<header class="f2s-header">
			<div class="f2s-header-left">
				<div class="f2s-brand">
					<span class="f2s-brand-icon" aria-hidden="true">
						<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<rect x="3" y="3" width="18" height="18" rx="3"/>
							<path d="M3 9h18"/>
							<path d="M9 21V9"/>
						</svg>
					</span>
					<div>
						<div class="f2s-brand-title">
							<?php esc_html_e( 'Form2Sheet', 'form2sheet' ); ?>
							<span class="f2s-version-pill">v<?php echo esc_html( F2S_VERSION ); ?></span>
						</div>
						<p class="f2s-brand-sub"><?php esc_html_e( 'All-in-One WordPress Forms to Google Sheets Sync', 'form2sheet' ); ?></p>
					</div>
				</div>
			</div>

			<nav class="f2s-nav" role="tablist" aria-label="<?php esc_attr_e( 'Plugin sections', 'form2sheet' ); ?>">
				<button type="button" id="f2s-tab-dashboard" class="f2s-nav-tab is-active" role="tab" aria-selected="true" aria-controls="f2s-panel-dashboard" data-tab="dashboard">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>
					<span><?php esc_html_e( 'Dashboard', 'form2sheet' ); ?></span>
				</button>
				<button type="button" id="f2s-tab-integrations" class="f2s-nav-tab" role="tab" aria-selected="false" aria-controls="f2s-panel-integrations" data-tab="integrations">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
					<span><?php esc_html_e( 'Integrations', 'form2sheet' ); ?></span>
				</button>
				<button type="button" id="f2s-tab-wizard" class="f2s-nav-tab" role="tab" aria-selected="false" aria-controls="f2s-panel-wizard" data-tab="wizard">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
					<span><?php esc_html_e( 'Setup Wizard', 'form2sheet' ); ?></span>
				</button>
				<button type="button" id="f2s-tab-modules" class="f2s-nav-tab" role="tab" aria-selected="false" aria-controls="f2s-panel-modules" data-tab="modules">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>
					<span><?php esc_html_e( 'Modules', 'form2sheet' ); ?></span>
				</button>
				<button type="button" id="f2s-tab-logs" class="f2s-nav-tab<?php echo $f2s_show_logs_tab ? '' : ' f2s-hidden'; ?>" role="tab" aria-selected="false" aria-controls="f2s-panel-logs" data-tab="logs">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
					<span><?php esc_html_e( 'Sync Logs', 'form2sheet' ); ?></span>
					<span id="f2s-nav-fail-badge" class="f2s-badge f2s-badge-danger f2s-hidden">0</span>
				</button>
				<button type="button" id="f2s-tab-settings" class="f2s-nav-tab" role="tab" aria-selected="false" aria-controls="f2s-panel-settings" data-tab="settings">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
					<span><?php esc_html_e( 'Settings', 'form2sheet' ); ?></span>
				</button>
				<button type="button" id="f2s-tab-docs" class="f2s-nav-tab" role="tab" aria-selected="false" aria-controls="f2s-panel-docs" data-tab="docs">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
					<span><?php esc_html_e( 'Docs', 'form2sheet' ); ?></span>
				</button>
			</nav>

			<div class="f2s-header-actions">
				<button type="button" class="f2s-btn f2s-btn-primary" id="f2s-quick-new-feed">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
					<span><?php esc_html_e( 'New Integration', 'form2sheet' ); ?></span>
				</button>
			</div>
		</header>

		<!-- Main Content Panels -->
		<main class="f2s-main">
			<section id="f2s-panel-dashboard" class="f2s-panel is-active" role="tabpanel" aria-labelledby="f2s-tab-dashboard"></section>
			<section id="f2s-panel-integrations" class="f2s-panel" role="tabpanel" aria-labelledby="f2s-tab-integrations"></section>
			<section id="f2s-panel-wizard" class="f2s-panel" role="tabpanel" aria-labelledby="f2s-tab-wizard"></section>
			<section id="f2s-panel-modules" class="f2s-panel" role="tabpanel" aria-labelledby="f2s-tab-modules"></section>
			<section id="f2s-panel-logs" class="f2s-panel" role="tabpanel" aria-labelledby="f2s-tab-logs"></section>
			<section id="f2s-panel-settings" class="f2s-panel" role="tabpanel" aria-labelledby="f2s-tab-settings"></section>
			<section id="f2s-panel-docs" class="f2s-panel" role="tabpanel" aria-labelledby="f2s-tab-docs"></section>
		</main>

		<!-- Modal Host -->
		<div id="f2s-modal-backdrop" class="f2s-modal-backdrop f2s-hidden" role="dialog" aria-modal="true" aria-labelledby="f2s-modal-title">
			<div class="f2s-modal">
				<div class="f2s-modal-header">
					<h3 id="f2s-modal-title" class="f2s-modal-title"></h3>
					<button type="button" class="f2s-modal-close" id="f2s-modal-close" aria-label="<?php esc_attr_e( 'Close modal', 'form2sheet' ); ?>">&times;</button>
				</div>
				<div id="f2s-modal-body" class="f2s-modal-body"></div>
			</div>
		</div>

		<!-- Toast Container -->
		<div id="f2s-toasts" class="f2s-toasts" aria-live="polite"></div>
	</div>
</div>
