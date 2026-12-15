<?php
/**
 * Plugin activation, deactivation, and database schema management.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Activator
 */
class F2S_Activator {

	/**
	 * Run on plugin activation.
	 */
	public static function activate() {
		self::create_tables();
		self::set_default_options();
		self::maybe_migrate_legacy_gsp();
		self::auto_detect_initial_modules();
		self::schedule_events();
		update_option( 'f2s_db_version', F2S_DB_VERSION );
	}

	/**
	 * Run on plugin deactivation.
	 */
	public static function deactivate() {
		wp_clear_scheduled_hook( 'f2s_process_sync_queue' );
		wp_clear_scheduled_hook( 'f2s_cleanup_logs' );
	}

	/**
	 * Upgrade database schema if version changed.
	 */
	public static function maybe_upgrade_db() {
		if ( get_option( 'f2s_db_version' ) !== F2S_DB_VERSION ) {
			self::create_tables();
			self::set_default_options();
			self::maybe_migrate_legacy_gsp();
			self::schedule_events();
			update_option( 'f2s_db_version', F2S_DB_VERSION );
		}
	}

	/**
	 * Create custom database tables using dbDelta.
	 */
	public static function create_tables() {
		global $wpdb;

		$charset_collate = $wpdb->get_charset_collate();

		$accounts_table = $wpdb->prefix . 'f2s_accounts';
		$feeds_table    = $wpdb->prefix . 'f2s_feeds';
		$logs_table     = $wpdb->prefix . 'f2s_logs';

		$sql = "CREATE TABLE {$accounts_table} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			credential_id varchar(64) NOT NULL DEFAULT '',
			email varchar(191) NOT NULL DEFAULT '',
			display_name varchar(191) NOT NULL DEFAULT '',
			avatar_url text NOT NULL,
			access_token longtext NOT NULL,
			refresh_token longtext NOT NULL,
			token_expires_at datetime DEFAULT NULL,
			scope text NOT NULL,
			status varchar(32) NOT NULL DEFAULT 'connected',
			last_error text NOT NULL,
			created_at datetime NOT NULL,
			updated_at datetime NOT NULL,
			PRIMARY KEY  (id),
			UNIQUE KEY email (email)
		) {$charset_collate};

		CREATE TABLE {$feeds_table} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			name varchar(191) NOT NULL DEFAULT '',
			source_plugin varchar(64) NOT NULL DEFAULT 'gravityforms',
			form_id bigint(20) unsigned NOT NULL DEFAULT 0,
			account_id bigint(20) unsigned NOT NULL DEFAULT 0,
			spreadsheet_id varchar(191) NOT NULL DEFAULT '',
			spreadsheet_name varchar(255) NOT NULL DEFAULT '',
			sheet_name varchar(191) NOT NULL DEFAULT '',
			field_mapping longtext NOT NULL,
			conditional_logic longtext NOT NULL,
			settings longtext NOT NULL,
			is_active tinyint(1) NOT NULL DEFAULT 1,
			total_synced bigint(20) unsigned NOT NULL DEFAULT 0,
			total_failed bigint(20) unsigned NOT NULL DEFAULT 0,
			last_synced_at datetime DEFAULT NULL,
			created_at datetime NOT NULL,
			updated_at datetime NOT NULL,
			PRIMARY KEY  (id),
			KEY source_form (source_plugin,form_id),
			KEY account_id (account_id),
			KEY is_active (is_active)
		) {$charset_collate};

		CREATE TABLE {$logs_table} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			feed_id bigint(20) unsigned NOT NULL DEFAULT 0,
			source_plugin varchar(64) NOT NULL DEFAULT 'gravityforms',
			form_id bigint(20) unsigned NOT NULL DEFAULT 0,
			entry_id bigint(20) unsigned NOT NULL DEFAULT 0,
			status varchar(32) NOT NULL DEFAULT 'pending',
			action_type varchar(32) NOT NULL DEFAULT 'append',
			attempts tinyint(3) unsigned NOT NULL DEFAULT 0,
			row_number int(11) NOT NULL DEFAULT 0,
			payload longtext NOT NULL,
			response_message text NOT NULL,
			duration_ms int(11) NOT NULL DEFAULT 0,
			created_at datetime NOT NULL,
			updated_at datetime NOT NULL,
			PRIMARY KEY  (id),
			KEY feed_id (feed_id),
			KEY source_entry (source_plugin,entry_id),
			KEY status (status),
			KEY created_at (created_at)
		) {$charset_collate};";

		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		dbDelta( $sql );
	}

	/**
	 * Initialize default plugin settings.
	 */
	private static function set_default_options() {
		if ( false === get_option( 'f2s_general_settings', false ) ) {
			add_option(
				'f2s_general_settings',
				array(
					'sync_mode'           => 'realtime',
					'date_format'         => 'd/m/Y h:i:s A',
					'max_retries'         => 3,
					'log_retention_days'  => 30,
					'delete_on_uninstall' => 0,
					'show_gf_column'      => 1,
					'show_sync_logs_tab'  => 1,
					'debug_mode'          => 0,
				)
			);
		}
	}

	/**
	 * Auto-enable the single installed form plugin if only 1 is found, or wait for onboarding if multiple.
	 */
	private static function auto_detect_initial_modules() {
		if ( false !== get_option( 'f2s_enabled_modules', false ) ) {
			return;
		}

		$installed = array();
		if ( class_exists( 'GFForms' ) || self::is_plugin_active_safe( 'gravityforms/gravityforms.php' ) ) {
			$installed[] = 'gravityforms';
		}
		if ( defined( 'FLUENTFORM' ) || self::is_plugin_active_safe( 'fluentform/fluentform.php' ) ) {
			$installed[] = 'fluentform';
		}

		if ( 1 === count( $installed ) ) {
			add_option( 'f2s_enabled_modules', $installed );
			add_option( 'f2s_onboarding_completed', 1 );
		} else {
			add_option( 'f2s_enabled_modules', $installed );
			// Show module selection wizard when multiple (or zero) plugins are detected on first run.
			add_option( 'f2s_onboarding_completed', empty( $installed ) ? 1 : 0 );
		}
	}

	/**
	 * Safe wrapper around is_plugin_active().
	 *
	 * @param string $plugin Plugin basename.
	 * @return bool
	 */
	private static function is_plugin_active_safe( $plugin ) {
		if ( ! function_exists( 'is_plugin_active' ) ) {
			require_once ABSPATH . 'wp-admin/includes/plugin.php';
		}
		return function_exists( 'is_plugin_active' ) && is_plugin_active( $plugin );
	}

	/**
	 * Migrate legacy Gravity Sheet Pro (gsp_*) data if Form2Sheet tables are empty.
	 */
	private static function maybe_migrate_legacy_gsp() {
		global $wpdb;

		$f2s_accounts = $wpdb->prefix . 'f2s_accounts';
		$gsp_accounts = $wpdb->prefix . 'gsp_accounts';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$has_gsp = $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $gsp_accounts ) );
		if ( ! $has_gsp ) {
			return;
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$f2s_count = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i', $f2s_accounts ) );
		if ( $f2s_count > 0 ) {
			return;
		}

		$legacy_oauth = get_option( 'gsp_oauth_settings', false );
		if ( false !== $legacy_oauth && false === get_option( 'f2s_oauth_settings', false ) ) {
			add_option( 'f2s_oauth_settings', $legacy_oauth );
		}

		$legacy_general = get_option( 'gsp_general_settings', false );
		if ( false !== $legacy_general ) {
			update_option( 'f2s_general_settings', $legacy_general );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$wpdb->query(
			$wpdb->prepare(
				"INSERT IGNORE INTO %i (id, credential_id, email, display_name, avatar_url, access_token, refresh_token, token_expires_at, scope, status, last_error, created_at, updated_at) SELECT id, 'default', email, display_name, avatar_url, access_token, refresh_token, token_expires_at, scope, status, last_error, created_at, updated_at FROM %i",
				$f2s_accounts,
				$gsp_accounts
			)
		);

		$f2s_feeds = $wpdb->prefix . 'f2s_feeds';
		$gsp_feeds = $wpdb->prefix . 'gsp_feeds';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$has_gsp_feeds = $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $gsp_feeds ) );
		if ( $has_gsp_feeds ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$wpdb->query(
				$wpdb->prepare(
					"INSERT IGNORE INTO %i (id, name, source_plugin, form_id, account_id, spreadsheet_id, spreadsheet_name, sheet_name, field_mapping, conditional_logic, settings, is_active, total_synced, total_failed, last_synced_at, created_at, updated_at) SELECT id, name, 'gravityforms', form_id, account_id, spreadsheet_id, spreadsheet_name, sheet_name, field_mapping, conditional_logic, settings, is_active, total_synced, total_failed, last_synced_at, created_at, updated_at FROM %i",
					$f2s_feeds,
					$gsp_feeds
				)
			);
		}
	}

	/**
	 * Register custom 1-minute cron schedule for background queue retries.
	 *
	 * @param array $schedules Existing cron schedules.
	 * @return array
	 */
	public static function add_cron_interval( $schedules ) {
		if ( ! isset( $schedules['f2s_every_minute'] ) ) {
			$schedules['f2s_every_minute'] = array(
				'interval' => 60,
				'display'  => did_action( 'init' ) ? __( 'Every Minute (Form2Sheet)', 'form2sheet' ) : 'Every Minute (Form2Sheet)',
			);
		}
		return $schedules;
	}

	/**
	 * Schedule background retry and cleanup cron jobs.
	 */
	public static function schedule_events() {
		if ( ! wp_next_scheduled( 'f2s_process_sync_queue' ) ) {
			wp_schedule_event( time() + 60, 'f2s_every_minute', 'f2s_process_sync_queue' );
		}
		if ( ! wp_next_scheduled( 'f2s_cleanup_logs' ) ) {
			wp_schedule_event( time() + DAY_IN_SECONDS, 'daily', 'f2s_cleanup_logs' );
		}
	}
}
