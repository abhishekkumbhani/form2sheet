<?php
/**
 * Uninstall cleanup for Form2Sheet.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

$settings      = get_option( 'f2s_general_settings', array() );
$should_delete = ! empty( $settings['delete_on_uninstall'] );

if ( $should_delete ) {
	global $wpdb;

	$tables = array(
		$wpdb->prefix . 'f2s_accounts',
		$wpdb->prefix . 'f2s_feeds',
		$wpdb->prefix . 'f2s_logs',
	);

	foreach ( $tables as $table ) {
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.DirectDatabaseQuery.SchemaChange
		$wpdb->query( "DROP TABLE IF EXISTS {$table}" );
	}

	$options = array(
		'f2s_db_version',
		'f2s_oauth_settings',
		'f2s_oauth_apps',
		'f2s_general_settings',
		'f2s_enabled_modules',
		'f2s_onboarding_completed',
	);

	foreach ( $options as $option ) {
		delete_option( $option );
	}

	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
	$wpdb->query(
		$wpdb->prepare(
			"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
			$wpdb->esc_like( '_transient_f2s_' ) . '%',
			$wpdb->esc_like( '_transient_timeout_f2s_' ) . '%'
		)
	);
}

wp_unschedule_hook( 'f2s_process_sync_queue' );
wp_unschedule_hook( 'f2s_cleanup_logs' );
wp_unschedule_hook( 'f2s_async_sync_entry' );
