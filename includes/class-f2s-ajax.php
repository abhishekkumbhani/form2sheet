<?php
/**
 * AJAX endpoints for the Form2Sheet Admin SPA.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Ajax
 */
class F2S_Ajax {

	/**
	 * Singleton instance.
	 *
	 * @var F2S_Ajax|null
	 */
	private static $instance = null;

	/**
	 * Get singleton instance.
	 *
	 * @return F2S_Ajax
	 */
	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	/**
	 * Register all AJAX actions.
	 */
	private function __construct() {
		$actions = array(
			'f2s_get_dashboard_data',
			'f2s_save_enabled_modules',
			'f2s_save_oauth_settings',
			'f2s_delete_oauth_credential',
			'f2s_get_oauth_url',
			'f2s_disconnect_account',
			'f2s_get_spreadsheets',
			'f2s_get_worksheets',
			'f2s_get_sheet_columns',
			'f2s_verify_sheet_configuration',
			'f2s_create_sheet_headers',
			'f2s_create_custom_header',
			'f2s_update_custom_header',
			'f2s_delete_custom_header',
			'f2s_create_spreadsheet',
			'f2s_get_forms',
			'f2s_get_form_fields',
			'f2s_save_feed',
			'f2s_toggle_feed',
			'f2s_delete_feed',
			'f2s_set_freeze_header',
			'f2s_reorder_sheet_columns',
			'f2s_test_feed_sync',
			'f2s_manual_sync_entries',
			'f2s_sync_single_entry',
			'f2s_get_logs',
			'f2s_retry_log',
			'f2s_bulk_retry_logs',
			'f2s_clear_logs',
			'f2s_save_general_settings',
		);

		foreach ( $actions as $action ) {
			add_action( 'wp_ajax_' . $action, array( $this, str_replace( 'f2s_', 'ajax_', $action ) ) );
		}
	}

	/**
	 * Verify current user capability.
	 */
	private function authorize() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => __( 'Unauthorized request.', 'form2sheet' ) ), 403 );
		}
	}

	/**
	 * Save enabled form plugin modules (from Onboarding Wizard or Modules tab).
	 */
	public function ajax_save_enabled_modules() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$raw     = isset( $_POST['modules'] ) ? wp_unslash( $_POST['modules'] ) : '[]'; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$modules = is_string( $raw ) ? json_decode( $raw, true ) : $raw;

		if ( ! is_array( $modules ) ) {
			wp_send_json_error( array( 'message' => __( 'Invalid modules payload.', 'form2sheet' ) ) );
		}

		$saved = F2S_Module_Manager::instance()->save_enabled_slugs( $modules );

		wp_send_json_success(
			array(
				'enabled' => $saved,
				'message' => __( 'Enabled form modules updated.', 'form2sheet' ),
			)
		);
	}

	/**
	 * Return dashboard KPIs, modules overview, connected accounts, feeds, and recent activity.
	 */
	public function ajax_get_dashboard_data() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$manager         = F2S_Module_Manager::instance();
		$modules         = $manager->get_modules_overview();
		$active_adapters = $manager->get_active_adapters();

		$accounts     = F2S_Google_OAuth::get_accounts();
		$feeds_table  = $wpdb->prefix . 'f2s_feeds';
		$logs_table   = $wpdb->prefix . 'f2s_logs';
		$oauth_config = F2S_Google_OAuth::get_client_config();
		$general      = get_option( 'f2s_general_settings', array() );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$raw_feeds = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM %i ORDER BY id DESC', $feeds_table ), ARRAY_A );

		$account_map = array();
		foreach ( $accounts as $acc ) {
			$account_map[ (int) $acc['id'] ] = $acc;
		}

		$meta_by_source = array();
		$forms_summary  = array();
		foreach ( $active_adapters as $slug => $adapter ) {
			$meta_by_source[ $slug ] = $adapter->get_form_meta_map();
		}

		$active_feeds_by_key = array();
		$feeds               = array();
		$module_labels       = array(
			'gravityforms' => __( 'Gravity Forms', 'form2sheet' ),
			'fluentform'   => __( 'Fluent Forms', 'form2sheet' ),
			'cf7'          => __( 'Contact Form 7', 'form2sheet' ),
		);

		foreach ( (array) $raw_feeds as $row ) {
			$feed      = F2S_Sync_Engine::hydrate_feed( $row );
			$src       = $feed['source_plugin'];
			$fid       = (int) $feed['form_id'];
			$acc_id    = (int) $feed['account_id'];
			$form_meta = isset( $meta_by_source[ $src ][ $fid ] ) ? $meta_by_source[ $src ][ $fid ] : null;

			$feed['source_label']        = isset( $module_labels[ $src ] ) ? $module_labels[ $src ] : ucfirst( $src );
			$feed['form_title']          = $form_meta ? $form_meta['title'] : sprintf( '#%d', $fid );
			$feed['form_edit_url']       = $this->get_form_edit_url( $src, $fid );
			$feed['form_entries_url']    = $this->get_form_entries_url( $src, $fid );
			$feed['entry_count']         = $form_meta ? $form_meta['entries'] : 0;
			$feed['account_email']       = isset( $account_map[ $acc_id ] ) ? $account_map[ $acc_id ]['email'] : '';
			$feed['last_synced_display'] = $feed['last_synced_at']
				? wp_date( 'M j, Y g:i A', strtotime( $feed['last_synced_at'] . ' UTC' ) )
				: '';

			if ( ! empty( $feed['is_active'] ) ) {
				$k                         = $src . ':' . $fid;
				$active_feeds_by_key[ $k ] = isset( $active_feeds_by_key[ $k ] ) ? $active_feeds_by_key[ $k ] + 1 : 1;
			}

			$feeds[] = $feed;
		}

		foreach ( $active_adapters as $slug => $adapter ) {
			foreach ( $adapter->get_forms() as $f ) {
				$k               = $slug . ':' . $f['id'];
				$forms_summary[] = array(
					'id'           => (int) $f['id'],
					'title'        => $f['title'],
					'source'       => $slug,
					'source_label' => $adapter->get_label(),
					'entries'      => (int) $f['entry_count'],
					'active_feeds' => isset( $active_feeds_by_key[ $k ] ) ? $active_feeds_by_key[ $k ] : 0,
				);
			}
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$status_rows   = $wpdb->get_results( $wpdb->prepare( 'SELECT status, COUNT(*) AS cnt FROM %i GROUP BY status', $logs_table ), ARRAY_A );
		$status_counts = array(
			'synced'  => 0,
			'failed'  => 0,
			'pending' => 0,
		);
		$total_all     = 0;
		foreach ( (array) $status_rows as $sr ) {
			$c          = isset( $sr['cnt'] ) ? (int) $sr['cnt'] : 0;
			$total_all += $c;
			if ( isset( $sr['status'], $status_counts[ $sr['status'] ] ) ) {
				$status_counts[ $sr['status'] ] = $c;
			}
		}
		$total_synced  = $status_counts['synced'];
		$total_failed  = $status_counts['failed'];
		$total_pending = $status_counts['pending'];

		$since = gmdate( 'Y-m-d 00:00:00', time() - ( 13 * DAY_IN_SECONDS ) );
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$series_raw = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT DATE(created_at) as day, SUM(CASE WHEN status = 'synced' THEN 1 ELSE 0 END) as synced, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed FROM %i WHERE created_at >= %s GROUP BY DATE(created_at) ORDER BY day ASC",
				$logs_table,
				$since
			),
			ARRAY_A
		);

		$series_map = array();
		foreach ( (array) $series_raw as $item ) {
			$series_map[ $item['day'] ] = array(
				'synced' => (int) $item['synced'],
				'failed' => (int) $item['failed'],
			);
		}

		$activity_series = array();
		for ( $i = 13; $i >= 0; $i-- ) {
			$d_key             = gmdate( 'Y-m-d', time() - ( $i * DAY_IN_SECONDS ) );
			$activity_series[] = array(
				'date'   => $d_key,
				'label'  => wp_date( 'M j', strtotime( $d_key . ' UTC' ) ),
				'synced' => isset( $series_map[ $d_key ] ) ? $series_map[ $d_key ]['synced'] : 0,
				'failed' => isset( $series_map[ $d_key ] ) ? $series_map[ $d_key ]['failed'] : 0,
			);
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$recent_logs = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT l.*, f.name as feed_name, f.sheet_name FROM %i l LEFT JOIN %i f ON l.feed_id = f.id ORDER BY l.id DESC LIMIT 8',
				$logs_table,
				$feeds_table
			),
			ARRAY_A
		);

		$success_rate = $total_all > 0 ? round( ( $total_synced / $total_all ) * 100, 1 ) : 100;

		$raw_creds         = F2S_Google_OAuth::get_credentials();
		$oauth_credentials = array();
		foreach ( $raw_creds as $cred ) {
			$oauth_credentials[] = array(
				'id'            => $cred['id'],
				'label'         => $cred['label'],
				'client_id'     => $cred['client_id'],
				'client_secret' => $cred['client_secret'] ? '••••••••••••' : '',
				'is_configured' => $cred['is_configured'],
			);
		}

		wp_send_json_success(
			array(
				'modules'           => $modules,
				'needs_onboarding'  => $manager->needs_onboarding(),
				'accounts'          => $accounts,
				'feeds'             => $feeds,
				'forms_summary'     => $forms_summary,
				'stats'             => array(
					'total_synced'  => $total_synced,
					'total_failed'  => $total_failed,
					'total_pending' => $total_pending,
					'active_feeds'  => count(
						array_filter(
							$feeds,
							static function ( $f ) {
								return ! empty( $f['is_active'] ); }
						)
					),
					'total_feeds'   => count( $feeds ),
					'success_rate'  => $success_rate,
				),
				'activity_series'   => $activity_series,
				'recent_logs'       => is_array( $recent_logs ) ? $recent_logs : array(),
				'oauth_credentials' => $oauth_credentials,
				'oauth_config'      => array(
					'client_id'     => $oauth_config['client_id'],
					'client_secret' => $oauth_config['client_secret'] ? '••••••••••••' : '',
					'js_origin'     => isset( $oauth_config['js_origin'] ) ? $oauth_config['js_origin'] : F2S_Google_OAuth::get_js_origin(),
					'redirect_uri'  => $oauth_config['redirect_uri'],
					'is_configured' => $oauth_config['is_configured'],
				),
				'general'           => $general,
			)
		);
	}

	/**
	 * Handle the AJAX request to save oauth settings.
	 *
	 * @return mixed Result of ajax save oauth settings.
	 */
	public function ajax_save_oauth_settings() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$credential_id = isset( $_POST['credential_id'] ) ? sanitize_key( wp_unslash( $_POST['credential_id'] ) ) : '';
		$label         = isset( $_POST['label'] ) ? sanitize_text_field( wp_unslash( $_POST['label'] ) ) : '';
		$client_id     = isset( $_POST['client_id'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['client_id'] ) ) ) : '';
		$client_secret = isset( $_POST['client_secret'] ) ? trim( (string) wp_unslash( $_POST['client_secret'] ) ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized

		if ( '' === $client_id || preg_match( '/\s/', $client_id ) ) {
			wp_send_json_error( array( 'message' => __( 'Please enter a valid Google Client ID without spaces.', 'form2sheet' ) ) );
		}

		if ( '' === $credential_id && '' === $client_secret ) {
			wp_send_json_error( array( 'message' => __( 'Google Client Secret is required for a new credential.', 'form2sheet' ) ) );
		}

		$saved_id = F2S_Google_OAuth::save_credential( $credential_id, $label, $client_id, $client_secret );
		$config   = F2S_Google_OAuth::get_credential_by_id( $saved_id );

		wp_send_json_success(
			array(
				'credential_id' => $saved_id,
				'message'       => __( 'Google OAuth credentials saved securely.', 'form2sheet' ),
				'is_configured' => $config['is_configured'],
			)
		);
	}

	/**
	 * Handle the AJAX request to delete oauth credential.
	 *
	 * @return mixed Result of ajax delete oauth credential.
	 */
	public function ajax_delete_oauth_credential() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$credential_id = isset( $_POST['credential_id'] ) ? sanitize_key( wp_unslash( $_POST['credential_id'] ) ) : '';
		if ( '' === $credential_id ) {
			wp_send_json_error( array( 'message' => __( 'Invalid credential ID.', 'form2sheet' ) ) );
		}

		F2S_Google_OAuth::delete_credential( $credential_id );
		wp_send_json_success( array( 'message' => __( 'OAuth credential removed.', 'form2sheet' ) ) );
	}

	/**
	 * Handle the AJAX request to get oauth url.
	 *
	 * @return mixed Result of ajax get oauth url.
	 */
	public function ajax_get_oauth_url() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$credential_id = isset( $_POST['credential_id'] ) ? sanitize_key( wp_unslash( $_POST['credential_id'] ) ) : '';
		$url           = F2S_Google_OAuth::get_authorization_url( $credential_id );
		if ( is_wp_error( $url ) ) {
			wp_send_json_error( array( 'message' => $url->get_error_message() ) );
		}

		wp_send_json_success( array( 'auth_url' => $url ) );
	}

	/**
	 * Handle the AJAX request to disconnect account.
	 *
	 * @return mixed Result of ajax disconnect account.
	 */
	public function ajax_disconnect_account() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$account_id = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		if ( ! $account_id ) {
			wp_send_json_error( array( 'message' => __( 'Invalid account ID.', 'form2sheet' ) ) );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$affected_feeds = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i WHERE account_id = %d AND is_active = 1', $wpdb->prefix . 'f2s_feeds', $account_id ) );

		F2S_Google_OAuth::disconnect_account( $account_id );
		$msg = $affected_feeds > 0
			? sprintf(
				/* translators: %d: Number of active integrations */
				__( 'Google account disconnected. Note: %d active integration(s) using this account will need a connected account to resume syncing.', 'form2sheet' ),
				$affected_feeds
			)
			: __( 'Google account disconnected.', 'form2sheet' );
		wp_send_json_success( array( 'message' => $msg ) );
	}

	/**
	 * Handle the AJAX request to get spreadsheets.
	 *
	 * @return mixed Result of ajax get spreadsheets.
	 */
	public function ajax_get_spreadsheets() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$search     = isset( $_POST['search'] ) ? sanitize_text_field( wp_unslash( $_POST['search'] ) ) : '';

		if ( ! $account_id ) {
			wp_send_json_error( array( 'message' => __( 'Please select a Google account.', 'form2sheet' ) ) );
		}

		$files = F2S_Google_Sheets::list_spreadsheets( $account_id, $search );
		if ( is_wp_error( $files ) ) {
			wp_send_json_error( array( 'message' => $files->get_error_message() ) );
		}

		wp_send_json_success( array( 'spreadsheets' => $files ) );
	}

	/**
	 * Handle the AJAX request to get worksheets.
	 *
	 * @return mixed Result of ajax get worksheets.
	 */
	public function ajax_get_worksheets() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';

		if ( ! $account_id || '' === $spreadsheet_id ) {
			wp_send_json_error( array( 'message' => __( 'Missing spreadsheet parameters.', 'form2sheet' ) ) );
		}

		$meta = F2S_Google_Sheets::get_spreadsheet( $account_id, $spreadsheet_id );
		if ( is_wp_error( $meta ) ) {
			wp_send_json_error( array( 'message' => $meta->get_error_message() ) );
		}

		wp_send_json_success( $meta );
	}

	/**
	 * Handle the AJAX request to get sheet columns.
	 *
	 * @return mixed Result of ajax get sheet columns.
	 */
	public function ajax_get_sheet_columns() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';
		$sheet_name     = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : '';
		$source_plugin  = isset( $_POST['source_plugin'] ) ? sanitize_key( wp_unslash( $_POST['source_plugin'] ) ) : 'gravityforms';
		$form_id        = isset( $_POST['form_id'] ) ? absint( $_POST['form_id'] ) : 0;

		if ( ! $account_id || '' === $spreadsheet_id || '' === $sheet_name ) {
			wp_send_json_error( array( 'message' => __( 'Account, Spreadsheet, and Worksheet are required.', 'form2sheet' ) ) );
		}

		$headers = F2S_Google_Sheets::get_sheet_headers( $account_id, $spreadsheet_id, $sheet_name );
		if ( is_wp_error( $headers ) ) {
			wp_send_json_error( array( 'message' => $headers->get_error_message() ) );
		}

		$auto_mapping = $form_id ? F2S_Field_Mapper::auto_map_headers( $headers, $source_plugin, $form_id ) : array();

		wp_send_json_success(
			array(
				'headers'      => $headers,
				'auto_mapping' => $auto_mapping,
			)
		);
	}

	/**
	 * Verify live Google Sheet configuration & Row 1 headers before proceeding from Step 4.
	 */
	public function ajax_verify_sheet_configuration() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';
		$sheet_name     = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : '';
		$source_plugin  = isset( $_POST['source_plugin'] ) ? sanitize_key( wp_unslash( $_POST['source_plugin'] ) ) : 'gravityforms';
		$form_id        = isset( $_POST['form_id'] ) ? absint( $_POST['form_id'] ) : 0;
		$order_changed  = isset( $_POST['order_changed'] ) && filter_var( wp_unslash( $_POST['order_changed'] ), FILTER_VALIDATE_BOOLEAN ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$raw_expected   = isset( $_POST['expected_headers'] ) ? wp_unslash( $_POST['expected_headers'] ) : '[]'; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$expected       = is_string( $raw_expected ) ? json_decode( $raw_expected, true ) : $raw_expected;

		if ( ! $account_id || '' === $spreadsheet_id || '' === $sheet_name || ! $form_id ) {
			wp_send_json_success(
				array(
					'valid'      => false,
					'issue_step' => 3,
					'issue_code' => 'missing_config',
					'message'    => __( 'Spreadsheet or form selection is incomplete. Please return to Step 3 (Sheet & Tab) and refresh your configuration.', 'form2sheet' ),
				)
			);
		}

		// 1. Verify source form still exists & has fields.
		$form_fields = F2S_Field_Mapper::get_form_fields( $source_plugin, $form_id );
		if ( empty( $form_fields ) ) {
			wp_send_json_success(
				array(
					'valid'      => false,
					'issue_step' => 2,
					'issue_code' => 'form_missing',
					'message'    => __( 'The selected form could not be found or has no mappable fields. Please go to Step 2 (Source Form) and refresh.', 'form2sheet' ),
				)
			);
		}

		// 2. Verify spreadsheet is still accessible and worksheet tab still exists.
		$meta = F2S_Google_Sheets::get_spreadsheet( $account_id, $spreadsheet_id );
		if ( is_wp_error( $meta ) ) {
			wp_send_json_success(
				array(
					'valid'      => false,
					'issue_step' => 3,
					'issue_code' => 'spreadsheet_unavailable',
					'message'    => __( 'Google Spreadsheet could not be accessed (it may have been deleted or permissions changed). Please go to Step 3 (Sheet & Tab) and refresh.', 'form2sheet' ),
				)
			);
		}

		$sheet_exists = false;
		if ( ! empty( $meta['sheets'] ) && is_array( $meta['sheets'] ) ) {
			foreach ( $meta['sheets'] as $ws ) {
				if ( isset( $ws['title'] ) && (string) $ws['title'] === $sheet_name ) {
					$sheet_exists = true;
					break;
				}
			}
		}

		if ( ! $sheet_exists ) {
			wp_send_json_success(
				array(
					'valid'      => false,
					'issue_step' => 3,
					'issue_code' => 'worksheet_missing',
					'message'    => sprintf(
						/* translators: %s: Worksheet name */
						__( 'Worksheet "%s" no longer exists in Google Sheets (it may have been renamed or deleted). Please go to Step 3 (Sheet & Tab), click Refresh, and select the updated tab.', 'form2sheet' ),
						$sheet_name
					),
				)
			);
		}

		// 3. Verify live Row 1 headers against wizard's mapped headers.
		$live_headers = F2S_Google_Sheets::get_sheet_headers( $account_id, $spreadsheet_id, $sheet_name );
		if ( is_wp_error( $live_headers ) ) {
			wp_send_json_success(
				array(
					'valid'      => false,
					'issue_step' => 3,
					'issue_code' => 'headers_fetch_failed',
					'message'    => $live_headers->get_error_message(),
				)
			);
		}

		$expected_list = array();
		if ( is_array( $expected ) ) {
			foreach ( $expected as $item ) {
				$expected_list[] = trim( (string) $item );
			}
		}

		$live_list = array();
		foreach ( (array) $live_headers as $lh ) {
			$live_list[] = isset( $lh['name'] ) ? trim( (string) $lh['name'] ) : '';
		}

		if ( $order_changed ) {
			$sorted_exp  = $expected_list;
			$sorted_live = $live_list;
			sort( $sorted_exp );
			sort( $sorted_live );
			$mismatch = ( $sorted_exp !== $sorted_live );
		} else {
			$mismatch = ( $expected_list !== $live_list );
		}

		if ( $mismatch ) {
			wp_send_json_success(
				array(
					'valid'      => false,
					'issue_step' => 4,
					'issue_code' => 'headers_changed',
					'message'    => __( 'Google Sheet Row 1 headers have changed since they were loaded. Please click "Re-Detect Columns" in Step 4 (Column Mapping) to refresh and adjust your mapping before continuing.', 'form2sheet' ),
				)
			);
		}

		wp_send_json_success( array( 'valid' => true ) );
	}

	/**
	 * Handle the AJAX request to create sheet headers.
	 *
	 * @return mixed Result of ajax create sheet headers.
	 */
	public function ajax_create_sheet_headers() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';
		$sheet_name     = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : '';
		$source_plugin  = isset( $_POST['source_plugin'] ) ? sanitize_key( wp_unslash( $_POST['source_plugin'] ) ) : 'gravityforms';
		$form_id        = isset( $_POST['form_id'] ) ? absint( $_POST['form_id'] ) : 0;

		if ( ! $account_id || '' === $spreadsheet_id || '' === $sheet_name || ! $form_id ) {
			wp_send_json_error( array( 'message' => __( 'Missing parameters to generate headers.', 'form2sheet' ) ) );
		}

		$form_fields = F2S_Field_Mapper::get_form_fields( $source_plugin, $form_id );
		$headers     = array( 'Entry ID', 'Submission Date' );
		foreach ( $form_fields as $ff ) {
			if ( 'form' === $ff['group'] ) {
				$headers[] = ! empty( $ff['header'] ) ? $ff['header'] : $ff['label'];
			}
		}

		$options = array(
			'freeze_header' => ! isset( $_POST['freeze_header'] ) || filter_var( wp_unslash( $_POST['freeze_header'] ), FILTER_VALIDATE_BOOLEAN ), // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'bold_header'   => ! isset( $_POST['bold_header'] ) || filter_var( wp_unslash( $_POST['bold_header'] ), FILTER_VALIDATE_BOOLEAN ), // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'header_bg'     => ! isset( $_POST['header_bg'] ) || filter_var( wp_unslash( $_POST['header_bg'] ), FILTER_VALIDATE_BOOLEAN ), // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'auto_resize'   => ! isset( $_POST['auto_resize'] ) || filter_var( wp_unslash( $_POST['auto_resize'] ), FILTER_VALIDATE_BOOLEAN ), // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'insert_above'  => ! isset( $_POST['insert_above'] ) || filter_var( wp_unslash( $_POST['insert_above'] ), FILTER_VALIDATE_BOOLEAN ), // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		);

		$res = F2S_Google_Sheets::set_and_freeze_header_row( $account_id, $spreadsheet_id, $sheet_name, $headers, $options );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ) );
		}

		$detected     = F2S_Google_Sheets::get_sheet_headers( $account_id, $spreadsheet_id, $sheet_name );
		$auto_mapping = ! is_wp_error( $detected ) ? F2S_Field_Mapper::auto_map_headers( $detected, $source_plugin, $form_id ) : array();

		$msg = ! empty( $res['inserted_row'] )
			? __( 'Header row inserted above existing data and formatted in Google Sheets!', 'form2sheet' )
			: __( 'Header row created and formatted in Google Sheets!', 'form2sheet' );

		wp_send_json_success(
			array(
				'message'      => $msg,
				'headers'      => is_wp_error( $detected ) ? array() : $detected,
				'auto_mapping' => $auto_mapping,
			)
		);
	}

	/**
	 * Handle the AJAX request to create custom header.
	 *
	 * @return mixed Result of ajax create custom header.
	 */
	public function ajax_create_custom_header() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';
		$sheet_name     = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : '';
		$header_name    = isset( $_POST['header_name'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['header_name'] ) ) ) : '';
		$col_index      = isset( $_POST['col_index'] ) ? absint( $_POST['col_index'] ) : 0;

		if ( ! $account_id || '' === $spreadsheet_id || '' === $sheet_name ) {
			wp_send_json_error( array( 'message' => __( 'Missing spreadsheet details.', 'form2sheet' ) ) );
		}

		if ( '' === $header_name || ! preg_match( '/^[A-Za-z0-9 _-]+$/', $header_name ) ) {
			wp_send_json_error( array( 'message' => __( 'Custom Header Name may contain only letters (A-Z), numbers (0-9), spaces, dashes (-), and underscores (_).', 'form2sheet' ) ) );
		}

		$col_letter = F2S_Google_Sheets::index_to_column_letter( $col_index );
		$res        = F2S_Google_Sheets::set_cell_value( $account_id, $spreadsheet_id, $sheet_name, $col_letter . '1', $header_name );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ) );
		}

		wp_send_json_success(
			array(
				'column_index' => $col_index,
				'column'       => $col_letter,
				'sheet_header' => $header_name,
				/* translators: 1: Header name, 2: Column letter */
				'message'      => sprintf( __( 'Custom header "%1$s" added at column %2$s.', 'form2sheet' ), $header_name, $col_letter ),
			)
		);
	}

	/**
	 * Rename an existing Sheet Header cell in Row 1.
	 */
	public function ajax_update_custom_header() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';
		$sheet_name     = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : '';
		$header_name    = isset( $_POST['header_name'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['header_name'] ) ) ) : '';
		$col_index      = isset( $_POST['col_index'] ) ? absint( $_POST['col_index'] ) : 0;

		if ( ! $account_id || '' === $spreadsheet_id || '' === $sheet_name ) {
			wp_send_json_error( array( 'message' => __( 'Missing spreadsheet details.', 'form2sheet' ) ) );
		}

		if ( '' === $header_name || ! preg_match( '/^[A-Za-z0-9 _-]+$/', $header_name ) ) {
			wp_send_json_error( array( 'message' => __( 'Header Name may contain only letters (A-Z), numbers (0-9), spaces, dashes (-), and underscores (_).', 'form2sheet' ) ) );
		}

		$col_letter = F2S_Google_Sheets::index_to_column_letter( $col_index );
		$res        = F2S_Google_Sheets::set_cell_value( $account_id, $spreadsheet_id, $sheet_name, $col_letter . '1', $header_name );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ) );
		}

		wp_send_json_success(
			array(
				'column_index' => $col_index,
				'column'       => $col_letter,
				'sheet_header' => $header_name,
				/* translators: 1: Column letter, 2: Header name */
				'message'      => sprintf( __( 'Header at column %1$s updated to "%2$s".', 'form2sheet' ), $col_letter, $header_name ),
			)
		);
	}

	/**
	 * Delete a column from the Google Sheet by 0-based index.
	 */
	public function ajax_delete_custom_header() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';
		$sheet_name     = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : '';
		$col_index      = isset( $_POST['col_index'] ) ? absint( $_POST['col_index'] ) : 0;

		if ( ! $account_id || '' === $spreadsheet_id || '' === $sheet_name ) {
			wp_send_json_error( array( 'message' => __( 'Missing spreadsheet details.', 'form2sheet' ) ) );
		}

		$res = F2S_Google_Sheets::delete_column( $account_id, $spreadsheet_id, $sheet_name, $col_index );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ) );
		}

		wp_send_json_success(
			array(
				'message' => __( 'Column deleted from Google Sheet.', 'form2sheet' ),
			)
		);
	}

	/**
	 * Handle the AJAX request to create spreadsheet.
	 *
	 * @return mixed Result of ajax create spreadsheet.
	 */
	public function ajax_create_spreadsheet() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$title      = isset( $_POST['title'] ) ? sanitize_text_field( wp_unslash( $_POST['title'] ) ) : '';
		$sheet_name = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : 'Submissions';

		if ( ! $account_id || '' === $title ) {
			wp_send_json_error( array( 'message' => __( 'Account and Spreadsheet title are required.', 'form2sheet' ) ) );
		}

		$created = F2S_Google_Sheets::create_spreadsheet( $account_id, $title, $sheet_name );
		if ( is_wp_error( $created ) ) {
			wp_send_json_error( array( 'message' => $created->get_error_message() ) );
		}

		wp_send_json_success(
			array(
				'spreadsheet' => array(
					'id'   => $created['id'],
					'name' => $created['title'],
					'url'  => $created['url'],
				),
			)
		);
	}

	/**
	 * Get forms for a specific enabled source plugin (or all enabled plugins).
	 */
	public function ajax_get_forms() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$source_plugin = isset( $_POST['source_plugin'] ) ? sanitize_key( wp_unslash( $_POST['source_plugin'] ) ) : '';
		$manager       = F2S_Module_Manager::instance();

		if ( '' !== $source_plugin ) {
			$adapter = $manager->get_adapter( $source_plugin );
			$forms   = ( $adapter && $adapter->is_plugin_active() ) ? $adapter->get_forms() : array();
			wp_send_json_success( array( 'forms' => $forms ) );
		}

		$all_forms = array();
		foreach ( $manager->get_active_adapters() as $adapter ) {
			$all_forms = array_merge( $all_forms, $adapter->get_forms() );
		}

		wp_send_json_success( array( 'forms' => $all_forms ) );
	}

	/**
	 * Get mappable fields for a form in a source plugin.
	 */
	public function ajax_get_form_fields() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$source_plugin = isset( $_POST['source_plugin'] ) ? sanitize_key( wp_unslash( $_POST['source_plugin'] ) ) : 'gravityforms';
		$form_id       = isset( $_POST['form_id'] ) ? absint( $_POST['form_id'] ) : 0;
		$fields        = F2S_Field_Mapper::get_form_fields( $source_plugin, $form_id );

		$response = array( 'fields' => $fields );

		if ( isset( $_POST['headers'] ) ) {
			$raw_headers = wp_unslash( $_POST['headers'] ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			$decoded     = is_string( $raw_headers ) ? json_decode( $raw_headers, true ) : $raw_headers;
			if ( is_array( $decoded ) && $form_id ) {
				$sheet_headers = array();
				foreach ( $decoded as $h ) {
					if ( is_array( $h ) ) {
						$idx             = isset( $h['column_index'] ) ? absint( $h['column_index'] ) : count( $sheet_headers );
						$sheet_headers[] = array(
							'index'  => $idx,
							'column' => isset( $h['column'] ) ? sanitize_text_field( $h['column'] ) : F2S_Google_Sheets::index_to_column_letter( $idx ),
							'name'   => isset( $h['sheet_header'] ) ? sanitize_text_field( $h['sheet_header'] ) : '',
						);
					}
				}
				$response['auto_mapping'] = F2S_Field_Mapper::auto_map_headers( $sheet_headers, $source_plugin, $form_id );
			}
		}

		wp_send_json_success( $response );
	}

	/**
	 * Handle the AJAX request to save feed.
	 *
	 * @return mixed Result of ajax save feed.
	 */
	public function ajax_save_feed() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$raw_payload = isset( $_POST['feed'] ) ? wp_unslash( $_POST['feed'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$feed_data   = is_string( $raw_payload ) ? json_decode( $raw_payload, true ) : $raw_payload;

		if ( ! is_array( $feed_data ) ) {
			wp_send_json_error( array( 'message' => __( 'Invalid feed payload.', 'form2sheet' ) ) );
		}

		$feed_id          = isset( $feed_data['id'] ) ? absint( $feed_data['id'] ) : 0;
		$name             = isset( $feed_data['name'] ) ? sanitize_text_field( $feed_data['name'] ) : '';
		$source_plugin    = ! empty( $feed_data['source_plugin'] ) ? sanitize_key( $feed_data['source_plugin'] ) : 'gravityforms';
		$form_id          = isset( $feed_data['form_id'] ) ? absint( $feed_data['form_id'] ) : 0;
		$account_id       = isset( $feed_data['account_id'] ) ? absint( $feed_data['account_id'] ) : 0;
		$spreadsheet_id   = isset( $feed_data['spreadsheet_id'] ) ? sanitize_text_field( $feed_data['spreadsheet_id'] ) : '';
		$spreadsheet_name = isset( $feed_data['spreadsheet_name'] ) ? sanitize_text_field( $feed_data['spreadsheet_name'] ) : '';
		$sheet_name       = isset( $feed_data['sheet_name'] ) ? sanitize_text_field( $feed_data['sheet_name'] ) : '';
		$is_active        = isset( $feed_data['is_active'] ) ? (int) (bool) $feed_data['is_active'] : 1;

		if ( ! $form_id || ! $account_id || '' === $spreadsheet_id || '' === $sheet_name ) {
			wp_send_json_error( array( 'message' => __( 'Form, Google Account, Spreadsheet, and Worksheet are required.', 'form2sheet' ) ) );
		}

		if ( ! preg_match( '/^[A-Za-z0-9_-]{5,128}$/', $spreadsheet_id ) ) {
			wp_send_json_error( array( 'message' => __( 'Invalid Google Spreadsheet ID.', 'form2sheet' ) ) );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$account_exists = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i WHERE id = %d', $wpdb->prefix . 'f2s_accounts', $account_id ) );
		if ( $account_exists < 1 ) {
			wp_send_json_error( array( 'message' => __( 'Selected Google account was not found.', 'form2sheet' ) ) );
		}

		$adapter = F2S_Module_Manager::instance()->get_adapter( $source_plugin );
		if ( ! $adapter || ! $adapter->is_plugin_active() ) {
			wp_send_json_error( array( 'message' => __( 'Selected form plugin module is not active.', 'form2sheet' ) ) );
		}

		if ( '' === $name ) {
			if ( '' !== $spreadsheet_name ) {
				$name = $spreadsheet_name . ' — ' . $sheet_name;
			} else {
				$adapter = F2S_Module_Manager::instance()->get_adapter( $source_plugin );
				$form    = $adapter ? $adapter->get_form( $form_id ) : null;
				$title   = is_object( $form ) && ! empty( $form->title ) ? $form->title : ( is_array( $form ) && ! empty( $form['title'] ) ? $form['title'] : '' );
				$name    = '' !== $title ? $title . ' — ' . $sheet_name : $sheet_name;
			}
		}

		$clean_mapping = array();
		if ( ! empty( $feed_data['field_mapping'] ) && is_array( $feed_data['field_mapping'] ) ) {
			foreach ( $feed_data['field_mapping'] as $row ) {
				$clean_mapping[] = array(
					'column_index' => isset( $row['column_index'] ) ? absint( $row['column_index'] ) : 0,
					'column'       => isset( $row['column'] ) ? sanitize_text_field( $row['column'] ) : 'A',
					'sheet_header' => isset( $row['sheet_header'] ) ? sanitize_text_field( $row['sheet_header'] ) : '',
					'source_key'   => isset( $row['source_key'] ) ? sanitize_text_field( $row['source_key'] ) : '',
					'custom_value' => isset( $row['custom_value'] ) ? sanitize_text_field( $row['custom_value'] ) : '',
				);
			}
		}

		$raw_logic   = isset( $feed_data['conditional_logic'] ) && is_array( $feed_data['conditional_logic'] ) ? $feed_data['conditional_logic'] : array();
		$clean_rules = array();
		if ( ! empty( $raw_logic['rules'] ) && is_array( $raw_logic['rules'] ) ) {
			foreach ( $raw_logic['rules'] as $rule ) {
				$clean_rules[] = array(
					'field_id' => isset( $rule['field_id'] ) ? sanitize_text_field( $rule['field_id'] ) : '',
					'operator' => isset( $rule['operator'] ) ? sanitize_key( $rule['operator'] ) : 'is',
					'value'    => isset( $rule['value'] ) ? sanitize_text_field( $rule['value'] ) : '',
				);
			}
		}

		$clean_logic = array(
			'enabled'    => ! empty( $raw_logic['enabled'] ),
			'logic_type' => ( isset( $raw_logic['logic_type'] ) && 'any' === $raw_logic['logic_type'] ) ? 'any' : 'all',
			'rules'      => $clean_rules,
		);

		$raw_settings   = isset( $feed_data['settings'] ) && is_array( $feed_data['settings'] ) ? $feed_data['settings'] : array();
		$raw_hdr_opts   = isset( $raw_settings['header_options'] ) && is_array( $raw_settings['header_options'] ) ? $raw_settings['header_options'] : array();
		$raw_sync_mode  = isset( $raw_settings['sync_mode'] ) ? sanitize_key( $raw_settings['sync_mode'] ) : 'inherit';
		$raw_dup_mode   = isset( $raw_settings['duplicate_mode'] ) ? sanitize_key( $raw_settings['duplicate_mode'] ) : 'allow';
		$clean_settings = array(
			'sync_mode'              => in_array( $raw_sync_mode, array( 'inherit', 'realtime', 'background' ), true ) ? $raw_sync_mode : 'inherit',
			'duplicate_mode'         => in_array( $raw_dup_mode, array( 'allow', 'skip', 'update' ), true ) ? $raw_dup_mode : 'allow',
			'duplicate_column_index' => isset( $raw_settings['duplicate_column_index'] ) ? absint( $raw_settings['duplicate_column_index'] ) : 0,
			'value_input_option'     => ( isset( $raw_settings['value_input_option'] ) && 'RAW' === $raw_settings['value_input_option'] ) ? 'RAW' : 'USER_ENTERED',
			'date_format'            => isset( $raw_settings['date_format'] ) ? sanitize_text_field( $raw_settings['date_format'] ) : '',
			'sheet_gid'              => ( isset( $raw_settings['sheet_gid'] ) && '' !== (string) $raw_settings['sheet_gid'] ) ? absint( $raw_settings['sheet_gid'] ) : '',
			'header_options'         => array(
				'freeze_header' => isset( $raw_hdr_opts['freeze_header'] ) ? (bool) $raw_hdr_opts['freeze_header'] : true,
				'bold_header'   => isset( $raw_hdr_opts['bold_header'] ) ? (bool) $raw_hdr_opts['bold_header'] : true,
				'header_bg'     => ! empty( $raw_hdr_opts['header_bg'] ),
				'auto_resize'   => ! empty( $raw_hdr_opts['auto_resize'] ),
				'insert_above'  => ! empty( $raw_hdr_opts['insert_above'] ),
			),
		);

		if ( '' === $clean_settings['sheet_gid'] ) {
			$meta = F2S_Google_Sheets::get_spreadsheet( $account_id, $spreadsheet_id );
			if ( ! is_wp_error( $meta ) && ! empty( $meta['sheets'] ) && is_array( $meta['sheets'] ) ) {
				foreach ( $meta['sheets'] as $ws ) {
					if ( isset( $ws['title'], $ws['sheet_id'] ) && (string) $ws['title'] === $sheet_name ) {
						$clean_settings['sheet_gid'] = absint( $ws['sheet_id'] );
						break;
					}
				}
			}
		}

		$table = $wpdb->prefix . 'f2s_feeds';
		$now   = current_time( 'mysql', true );
		$data  = array(
			'name'              => $name,
			'source_plugin'     => $source_plugin,
			'form_id'           => $form_id,
			'account_id'        => $account_id,
			'spreadsheet_id'    => $spreadsheet_id,
			'spreadsheet_name'  => $spreadsheet_name,
			'sheet_name'        => $sheet_name,
			'field_mapping'     => wp_json_encode( $clean_mapping ),
			'conditional_logic' => wp_json_encode( $clean_logic ),
			'settings'          => wp_json_encode( $clean_settings ),
			'is_active'         => $is_active,
			'updated_at'        => $now,
		);

		if ( $feed_id > 0 ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$exists = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i WHERE id = %d', $table, $feed_id ) );
			if ( $exists < 1 ) {
				wp_send_json_error( array( 'message' => __( 'Integration to update was not found.', 'form2sheet' ) ) );
			}
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$updated = $wpdb->update( $table, $data, array( 'id' => $feed_id ) );
			if ( false === $updated ) {
				wp_send_json_error( array( 'message' => __( 'Database error while updating integration.', 'form2sheet' ) ) );
			}
		} else {
			$data['created_at'] = $now;
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
			$inserted = $wpdb->insert( $table, $data );
			$feed_id  = (int) $wpdb->insert_id;
			if ( false === $inserted || $feed_id < 1 ) {
				wp_send_json_error( array( 'message' => __( 'Database error while saving new integration.', 'form2sheet' ) ) );
			}
		}

		$this->apply_sheet_date_formatting( $account_id, $spreadsheet_id, $sheet_name, $source_plugin, $form_id, $clean_mapping, $clean_settings['date_format'] );

		wp_send_json_success(
			array(
				'feed_id' => $feed_id,
				'message' => __( 'Integration saved and activated!', 'form2sheet' ),
			)
		);
	}

	/**
	 * Handle the AJAX request to toggle feed.
	 *
	 * @return mixed Result of ajax toggle feed.
	 */
	public function ajax_toggle_feed() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$feed_id   = isset( $_POST['feed_id'] ) ? absint( $_POST['feed_id'] ) : 0;
		$is_active = ( isset( $_POST['is_active'] ) && filter_var( wp_unslash( $_POST['is_active'] ), FILTER_VALIDATE_BOOLEAN ) ) ? 1 : 0; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized

		if ( ! $feed_id ) {
			wp_send_json_error( array( 'message' => __( 'Invalid integration ID.', 'form2sheet' ) ) );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$updated = $wpdb->update(
			$wpdb->prefix . 'f2s_feeds',
			array(
				'is_active'  => $is_active,
				'updated_at' => current_time( 'mysql', true ),
			),
			array( 'id' => $feed_id ),
			array( '%d', '%s' ),
			array( '%d' )
		);

		if ( false === $updated ) {
			wp_send_json_error( array( 'message' => __( 'Could not update integration status.', 'form2sheet' ) ) );
		}

		wp_send_json_success( array( 'is_active' => $is_active ) );
	}

	/**
	 * Handle the AJAX request to delete feed.
	 *
	 * @return mixed Result of ajax delete feed.
	 */
	public function ajax_delete_feed() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$feed_id = isset( $_POST['feed_id'] ) ? absint( $_POST['feed_id'] ) : 0;
		if ( ! $feed_id ) {
			wp_send_json_error( array( 'message' => __( 'Invalid integration ID.', 'form2sheet' ) ) );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$deleted = $wpdb->delete( $wpdb->prefix . 'f2s_feeds', array( 'id' => $feed_id ), array( '%d' ) );
		if ( ! $deleted ) {
			wp_send_json_error( array( 'message' => __( 'Integration not found or already deleted.', 'form2sheet' ) ) );
		}

		wp_send_json_success( array( 'message' => __( 'Integration deleted.', 'form2sheet' ) ) );
	}

	/**
	 * Handle the AJAX request to test feed sync.
	 *
	 * @return mixed Result of ajax test feed sync.
	 */
	public function ajax_test_feed_sync() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$feed_id = isset( $_POST['feed_id'] ) ? absint( $_POST['feed_id'] ) : 0;
		$feed    = F2S_Sync_Engine::get_feed( $feed_id );
		if ( ! $feed ) {
			wp_send_json_error( array( 'message' => __( 'Feed not found.', 'form2sheet' ) ) );
		}

		$row_values = array();
		foreach ( $feed['field_mapping'] as $col ) {
			$idx                = isset( $col['column_index'] ) ? (int) $col['column_index'] : 0;
			$header             = ! empty( $col['sheet_header'] ) ? $col['sheet_header'] : $col['source_key'];
			$row_values[ $idx ] = ! empty( $col['source_key'] ) ? '[Test] ' . $header : '';
		}

		if ( empty( $row_values ) ) {
			wp_send_json_error( array( 'message' => __( 'No mapped columns to test.', 'form2sheet' ) ) );
		}

		ksort( $row_values );
		$max_idx = max( array_keys( $row_values ) );
		$ordered = array();
		for ( $i = 0; $i <= $max_idx; $i++ ) {
			$ordered[] = isset( $row_values[ $i ] ) ? $row_values[ $i ] : '';
		}

		$res = F2S_Google_Sheets::append_row( $feed['account_id'], $feed['spreadsheet_id'], $feed['sheet_name'], $ordered );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ) );
		}

		$date_override = isset( $feed['settings']['date_format'] ) ? $feed['settings']['date_format'] : '';
		$this->apply_sheet_date_formatting( $feed['account_id'], $feed['spreadsheet_id'], $feed['sheet_name'], $feed['source_plugin'], $feed['form_id'], $feed['field_mapping'], $date_override );

		wp_send_json_success(
			array(
				'message' => sprintf(
					/* translators: %d: Row number */
					__( 'Test row appended successfully at row %d!', 'form2sheet' ),
					isset( $res['row_number'] ) ? (int) $res['row_number'] : 0
				),
			)
		);
	}

	/**
	 * Handle the AJAX request to set freeze header.
	 *
	 * @return mixed Result of ajax set freeze header.
	 */
	public function ajax_set_freeze_header() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$feed_id = isset( $_POST['feed_id'] ) ? absint( $_POST['feed_id'] ) : 0;
		$feed    = F2S_Sync_Engine::get_feed( $feed_id );
		if ( ! $feed ) {
			wp_send_json_error( array( 'message' => __( 'Feed not found.', 'form2sheet' ) ) );
		}

		$form_fields = F2S_Field_Mapper::get_form_fields( $feed['source_plugin'], $feed['form_id'] );
		$label_map   = array();
		foreach ( $form_fields as $ff ) {
			$label_map[ $ff['key'] ] = ! empty( $ff['header'] ) ? $ff['header'] : $ff['label'];
		}

		$headers = array();
		if ( ! empty( $feed['field_mapping'] ) ) {
			foreach ( $feed['field_mapping'] as $col ) {
				$idx   = isset( $col['column_index'] ) ? (int) $col['column_index'] : count( $headers );
				$label = ! empty( $col['sheet_header'] ) ? $col['sheet_header'] : '';
				if ( '' === $label && ! empty( $col['source_key'] ) && isset( $label_map[ $col['source_key'] ] ) ) {
					$label = $label_map[ $col['source_key'] ];
				}
				if ( '' === $label ) {
					$label = 'Column ' . F2S_Google_Sheets::index_to_column_letter( $idx );
				}
				$headers[ $idx ] = $label;
			}
			ksort( $headers );
			$max_idx = max( array_keys( $headers ) );
			$ordered = array();
			for ( $i = 0; $i <= $max_idx; $i++ ) {
				$ordered[] = isset( $headers[ $i ] ) ? $headers[ $i ] : 'Column ' . F2S_Google_Sheets::index_to_column_letter( $i );
			}
			$headers = $ordered;
		} else {
			$headers = array( 'Entry ID', 'Submission Date' );
			foreach ( $form_fields as $ff ) {
				if ( 'form' === $ff['group'] ) {
					$headers[] = ! empty( $ff['header'] ) ? $ff['header'] : $ff['label'];
				}
			}
		}

		$saved_hdr_opts = isset( $feed['settings']['header_options'] ) && is_array( $feed['settings']['header_options'] ) ? $feed['settings']['header_options'] : array();
		$hdr_options    = array(
			'freeze_header' => isset( $saved_hdr_opts['freeze_header'] ) ? (bool) $saved_hdr_opts['freeze_header'] : true,
			'bold_header'   => isset( $saved_hdr_opts['bold_header'] ) ? (bool) $saved_hdr_opts['bold_header'] : true,
			'header_bg'     => ! empty( $saved_hdr_opts['header_bg'] ),
			'auto_resize'   => ! empty( $saved_hdr_opts['auto_resize'] ),
			'insert_above'  => ! empty( $saved_hdr_opts['insert_above'] ),
		);

		$res = F2S_Google_Sheets::set_and_freeze_header_row( $feed['account_id'], $feed['spreadsheet_id'], $feed['sheet_name'], $headers, $hdr_options );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ) );
		}

		$date_override = isset( $feed['settings']['date_format'] ) ? $feed['settings']['date_format'] : '';
		$this->apply_sheet_date_formatting( $feed['account_id'], $feed['spreadsheet_id'], $feed['sheet_name'], $feed['source_plugin'], $feed['form_id'], $feed['field_mapping'], $date_override );

		$msg = ! empty( $res['inserted_row'] )
			? __( 'Header row inserted above existing data and Row 1 frozen!', 'form2sheet' )
			: __( 'Header row verified and Row 1 frozen!', 'form2sheet' );

		wp_send_json_success( array( 'message' => $msg ) );
	}

	/**
	 * Handle the AJAX request to reorder sheet columns.
	 *
	 * @return mixed Result of ajax reorder sheet columns.
	 */
	public function ajax_reorder_sheet_columns() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$account_id     = isset( $_POST['account_id'] ) ? absint( $_POST['account_id'] ) : 0;
		$spreadsheet_id = isset( $_POST['spreadsheet_id'] ) ? sanitize_text_field( wp_unslash( $_POST['spreadsheet_id'] ) ) : '';
		$sheet_name     = isset( $_POST['sheet_name'] ) ? sanitize_text_field( wp_unslash( $_POST['sheet_name'] ) ) : '';
		$raw_headers    = isset( $_POST['headers'] ) ? wp_unslash( $_POST['headers'] ) : '[]'; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$headers        = is_string( $raw_headers ) ? json_decode( $raw_headers, true ) : $raw_headers;

		if ( ! $account_id || '' === $spreadsheet_id || '' === $sheet_name || ! is_array( $headers ) ) {
			wp_send_json_error( array( 'message' => __( 'Invalid parameters for column reorder.', 'form2sheet' ) ) );
		}

		$clean_headers = array_map( 'sanitize_text_field', $headers );
		$res           = F2S_Google_Sheets::reorder_columns_by_headers( $account_id, $spreadsheet_id, $sheet_name, $clean_headers );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ) );
		}

		wp_send_json_success( array( 'message' => __( 'Google Sheet columns reordered to match your mapping!', 'form2sheet' ) ) );
	}

	/**
	 * Handle the AJAX request to manual sync entries.
	 *
	 * @return mixed Result of ajax manual sync entries.
	 */
	public function ajax_manual_sync_entries() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$feed_id          = isset( $_POST['feed_id'] ) ? absint( $_POST['feed_id'] ) : 0;
		$limit            = isset( $_POST['limit'] ) ? min( 10, max( 1, absint( $_POST['limit'] ) ) ) : 10;
		$offset           = isset( $_POST['offset'] ) ? absint( $_POST['offset'] ) : 0;
		$backfill_mode    = isset( $_POST['backfill_mode'] ) ? sanitize_key( wp_unslash( $_POST['backfill_mode'] ) ) : 'skip_synced';
		$dedupe_col_index = isset( $_POST['dedupe_column_index'] ) ? absint( $_POST['dedupe_column_index'] ) : 0;

		if ( ! in_array( $backfill_mode, array( 'skip_synced', 'dedupe_skip', 'dedupe_update', 'all' ), true ) ) {
			wp_send_json_error( array( 'message' => __( 'Invalid backfill sync mode.', 'form2sheet' ) ) );
		}

		$feed = F2S_Sync_Engine::get_feed( $feed_id );
		if ( ! $feed ) {
			wp_send_json_error( array( 'message' => __( 'Feed not found.', 'form2sheet' ) ) );
		}

		$adapter = F2S_Module_Manager::instance()->get_adapter( $feed['source_plugin'] );
		if ( ! $adapter || ! $adapter->is_plugin_active() ) {
			wp_send_json_error( array( 'message' => __( 'The source form plugin for this integration is not active.', 'form2sheet' ) ) );
		}

		$form = $adapter->get_form( $feed['form_id'] );
		if ( ! $form ) {
			wp_send_json_error( array( 'message' => __( 'Associated form not found.', 'form2sheet' ) ) );
		}

		if ( 'dedupe_skip' === $backfill_mode || 'dedupe_update' === $backfill_mode ) {
			$feed['settings']['duplicate_mode']         = ( 'dedupe_update' === $backfill_mode ) ? 'update' : 'skip';
			$feed['settings']['duplicate_column_index'] = $dedupe_col_index;
		} elseif ( 'all' === $backfill_mode ) {
			$feed['settings']['duplicate_mode'] = 'allow';
		}

		$already_synced_map = array();
		if ( 'skip_synced' === $backfill_mode ) {
			global $wpdb;
			$logs_table = $wpdb->prefix . 'f2s_logs';
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$synced_ids         = $wpdb->get_col(
				$wpdb->prepare(
					"SELECT DISTINCT entry_id FROM %i WHERE feed_id = %d AND status = 'synced' AND entry_id > 0",
					$logs_table,
					$feed_id
				)
			);
			$already_synced_map = array_flip( array_map( 'absint', (array) $synced_ids ) );
		}

		$entries = $adapter->get_entries( $feed['form_id'], $offset, $limit );
		$synced  = 0;
		$skipped = 0;
		$failed  = 0;
		$engine  = F2S_Sync_Engine::instance();

		if ( 0 === $offset ) {
			$date_override = isset( $feed['settings']['date_format'] ) ? $feed['settings']['date_format'] : '';
			$this->apply_sheet_date_formatting( $feed['account_id'], $feed['spreadsheet_id'], $feed['sheet_name'], $feed['source_plugin'], $feed['form_id'], $feed['field_mapping'], $date_override );
		}

		foreach ( $entries as $entry ) {
			$eid = isset( $entry['id'] ) ? absint( $entry['id'] ) : 0;
			if ( 'skip_synced' === $backfill_mode && $eid > 0 && isset( $already_synced_map[ $eid ] ) ) {
				++$skipped;
				continue;
			}
			if ( ! F2S_Sync_Engine::is_condition_met( $feed, $form, $entry ) ) {
				++$skipped;
				continue;
			}
			$res = $engine->sync_entry_to_feed( $feed, $form, $entry );
			if ( ! empty( $res['skipped'] ) ) {
				++$skipped;
			} elseif ( ! empty( $res['success'] ) ) {
				++$synced;
			} else {
				++$failed;
			}
		}

		$total_entries = $adapter->count_entries( $feed['form_id'] );

		wp_send_json_success(
			array(
				'processed' => count( $entries ),
				'total'     => $total_entries,
				'synced'    => $synced,
				'skipped'   => $skipped,
				'failed'    => $failed,
				'message'   => sprintf(
					/* translators: 1: Synced count, 2: Skipped count, 3: Failed count */
					__( 'Manual sync finished: %1$d synced, %2$d skipped, %3$d failed.', 'form2sheet' ),
					$synced,
					$skipped,
					$failed
				),
			)
		);
	}

	/**
	 * Handle the AJAX request to sync single entry.
	 *
	 * @return mixed Result of ajax sync single entry.
	 */
	public function ajax_sync_single_entry() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$source_plugin = isset( $_POST['source_plugin'] ) ? sanitize_key( wp_unslash( $_POST['source_plugin'] ) ) : 'gravityforms';
		$entry_id      = isset( $_POST['entry_id'] ) ? absint( $_POST['entry_id'] ) : 0;
		$form_id       = isset( $_POST['form_id'] ) ? absint( $_POST['form_id'] ) : 0;

		$adapter = F2S_Module_Manager::instance()->get_adapter( $source_plugin );
		if ( ! $adapter || ! $adapter->is_plugin_active() ) {
			wp_send_json_error( array( 'message' => __( 'Source form plugin is not active.', 'form2sheet' ) ) );
		}

		$entry = $adapter->get_entry( $entry_id );
		if ( ! $entry ) {
			wp_send_json_error( array( 'message' => __( 'Entry not found.', 'form2sheet' ) ) );
		}

		if ( ! $form_id && isset( $entry['form_id'] ) ) {
			$form_id = absint( $entry['form_id'] );
		}

		$form = $adapter->get_form( $form_id );
		if ( ! $form ) {
			wp_send_json_error( array( 'message' => __( 'Form not found.', 'form2sheet' ) ) );
		}

		$feeds = F2S_Sync_Engine::get_active_feeds_for_form( $form_id, $source_plugin );
		if ( empty( $feeds ) ) {
			wp_send_json_error( array( 'message' => __( 'No active Google Sheets integration found for this form.', 'form2sheet' ) ) );
		}

		$engine   = F2S_Sync_Engine::instance();
		$synced   = 0;
		$failed   = 0;
		$html     = '';
		$last_err = '';

		foreach ( $feeds as $feed ) {
			$date_override = isset( $feed['settings']['date_format'] ) ? $feed['settings']['date_format'] : '';
			$this->apply_sheet_date_formatting( $feed['account_id'], $feed['spreadsheet_id'], $feed['sheet_name'], $source_plugin, $form_id, $feed['field_mapping'], $date_override );

			$res       = $engine->sync_entry_to_feed( $feed, $form, $entry );
			$sheet_url = 'https://docs.google.com/spreadsheets/d/' . rawurlencode( $feed['spreadsheet_id'] );

			if ( ! empty( $res['success'] ) ) {
				++$synced;
				/* translators: %d: Google Sheet row number */
				$row_label = sprintf( __( 'Row %d', 'form2sheet' ), (int) $res['row_number'] );
				$row_badge = ! empty( $res['row_number'] )
					? ' <span style="opacity:0.9;font-weight:400;">(' . esc_html( $row_label ) . ')</span>'
					: '';
				/* translators: %s: Spreadsheet title */
				$added_label = sprintf( __( 'Added to %s', 'form2sheet' ), $feed['spreadsheet_name'] );
				$html       .= '<div style="background:#6b9b2d;color:#fff;padding:12px;border-radius:4px;margin-bottom:10px;line-height:1.45;">'
					. '<div style="font-weight:600;">&#10004; ' . esc_html( $added_label ) . $row_badge . '</div>'
					. '<div style="margin-top:4px;word-break:break-all;"><a href="' . esc_url( $sheet_url ) . '" target="_blank" rel="noopener noreferrer" style="color:#fff;text-decoration:underline;">' . esc_html( $feed['spreadsheet_id'] ) . '</a></div>'
					. '</div>';
			} else {
				++$failed;
				$last_err = isset( $res['message'] ) ? $res['message'] : __( 'Sync failed.', 'form2sheet' );
				$html    .= '<div style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 12px;border-radius:4px;margin-bottom:10px;">'
					. '<strong>' . esc_html( $feed['name'] ) . ':</strong> ' . esc_html( $last_err )
					. '</div>';
			}
		}

		if ( 0 === $synced && $failed > 0 ) {
			wp_send_json_error( array( 'message' => $last_err ) );
		}

		wp_send_json_success(
			array(
				'message' => sprintf(
					/* translators: 1: Synced count, 2: Failed count */
					__( 'Entry synced to %1$d sheet(s) (%2$d failed).', 'form2sheet' ),
					$synced,
					$failed
				),
				'html'    => $html,
			)
		);
	}

	/**
	 * Handle the AJAX request to get logs.
	 *
	 * @return mixed Result of ajax get logs.
	 */
	public function ajax_get_logs() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$status           = isset( $_POST['status'] ) ? sanitize_key( wp_unslash( $_POST['status'] ) ) : 'all';
		$allowed_statuses = array( 'all', 'synced', 'failed', 'pending', 'skipped' );
		if ( ! in_array( $status, $allowed_statuses, true ) ) {
			wp_send_json_error( array( 'message' => __( 'Invalid log status filter.', 'form2sheet' ) ) );
		}
		$feed_id = isset( $_POST['feed_id'] ) ? absint( $_POST['feed_id'] ) : 0;
		$page    = isset( $_POST['page'] ) ? max( 1, absint( $_POST['page'] ) ) : 1;
		$per     = 25;
		$offset  = ( $page - 1 ) * $per;

		$logs_table  = $wpdb->prefix . 'f2s_logs';
		$feeds_table = $wpdb->prefix . 'f2s_feeds';
		$has_status  = ( 'all' !== $status && '' !== $status );
		$has_feed    = ( $feed_id > 0 );

		if ( $has_status && $has_feed ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$total = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i l WHERE l.status = %s AND l.feed_id = %d', $logs_table, $status, $feed_id ) );
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT l.*, f.name as feed_name, f.sheet_name FROM %i l LEFT JOIN %i f ON l.feed_id = f.id WHERE l.status = %s AND l.feed_id = %d ORDER BY l.id DESC LIMIT %d OFFSET %d', $logs_table, $feeds_table, $status, $feed_id, $per, $offset ), ARRAY_A );
		} elseif ( $has_status ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$total = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i l WHERE l.status = %s', $logs_table, $status ) );
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT l.*, f.name as feed_name, f.sheet_name FROM %i l LEFT JOIN %i f ON l.feed_id = f.id WHERE l.status = %s ORDER BY l.id DESC LIMIT %d OFFSET %d', $logs_table, $feeds_table, $status, $per, $offset ), ARRAY_A );
		} elseif ( $has_feed ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$total = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i l WHERE l.feed_id = %d', $logs_table, $feed_id ) );
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT l.*, f.name as feed_name, f.sheet_name FROM %i l LEFT JOIN %i f ON l.feed_id = f.id WHERE l.feed_id = %d ORDER BY l.id DESC LIMIT %d OFFSET %d', $logs_table, $feeds_table, $feed_id, $per, $offset ), ARRAY_A );
		} else {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$total = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i l', $logs_table ) );
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT l.*, f.name as feed_name, f.sheet_name FROM %i l LEFT JOIN %i f ON l.feed_id = f.id ORDER BY l.id DESC LIMIT %d OFFSET %d', $logs_table, $feeds_table, $per, $offset ), ARRAY_A );
		}

		wp_send_json_success(
			array(
				'logs'       => is_array( $rows ) ? $rows : array(),
				'total'      => $total,
				'page'       => $page,
				'totalPages' => max( 1, (int) ceil( $total / $per ) ),
			)
		);
	}

	/**
	 * Handle the AJAX request to retry log.
	 *
	 * @return mixed Result of ajax retry log.
	 */
	public function ajax_retry_log() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$log_id = isset( $_POST['log_id'] ) ? absint( $_POST['log_id'] ) : 0;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$log = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM %i WHERE id = %d LIMIT 1', $wpdb->prefix . 'f2s_logs', $log_id ), ARRAY_A );

		if ( ! $log ) {
			wp_send_json_error( array( 'message' => __( 'Log entry not found.', 'form2sheet' ) ) );
		}

		if ( isset( $log['status'] ) && 'synced' === $log['status'] ) {
			wp_send_json_error( array( 'message' => __( 'This entry is already synced.', 'form2sheet' ) ) );
		}

		if ( empty( $log['entry_id'] ) ) {
			wp_send_json_error( array( 'message' => __( 'No entry ID associated with this log.', 'form2sheet' ) ) );
		}

		$res = F2S_Sync_Engine::instance()->retry_log_record( $log );
		if ( empty( $res['success'] ) ) {
			wp_send_json_error( array( 'message' => $res['message'] ) );
		}

		wp_send_json_success( array( 'message' => $res['message'] ) );
	}

	/**
	 * Handle the AJAX request to bulk retry logs.
	 *
	 * @return mixed Result of ajax bulk retry logs.
	 */
	public function ajax_bulk_retry_logs() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		$logs_table = $wpdb->prefix . 'f2s_logs';

		// Process up to 5 failed logs immediately to avoid PHP timeouts, and queue remaining ones via WP-Cron.
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$failed_logs = $wpdb->get_results(
			$wpdb->prepare( "SELECT id, feed_id, entry_id, payload FROM %i WHERE status = 'failed' AND entry_id > 0 ORDER BY id DESC LIMIT 5", $logs_table ),
			ARRAY_A
		);

		$succeeded = 0;
		$failed    = 0;
		$engine    = F2S_Sync_Engine::instance();

		foreach ( (array) $failed_logs as $item ) {
			$res = $engine->retry_log_record( $item );
			if ( ! empty( $res['success'] ) ) {
				++$succeeded;
			} else {
				++$failed;
			}
		}

		// Queue any remaining failed logs for background WP-Cron retry.
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$queued_more = (int) $wpdb->query(
			$wpdb->prepare(
				"UPDATE %i SET status = 'pending', attempts = 0, updated_at = %s WHERE status = 'failed' AND entry_id > 0",
				$logs_table,
				gmdate( 'Y-m-d H:i:s', time() - 180 )
			)
		);
		if ( $queued_more > 0 ) {
			wp_schedule_single_event( time(), 'f2s_process_sync_queue' );
			if ( function_exists( 'spawn_cron' ) ) {
				spawn_cron();
			}
		}

		$msg = sprintf(
			/* translators: 1: Succeeded count, 2: Failed count */
			__( 'Bulk retry complete: %1$d succeeded, %2$d still failing.', 'form2sheet' ),
			$succeeded,
			$failed
		);
		if ( $queued_more > 0 ) {
			$msg .= ' ' . sprintf(
				/* translators: %d: Queued log count */
				__( '%d additional failed entries queued for background retry.', 'form2sheet' ),
				$queued_more
			);
		}

		wp_send_json_success(
			array(
				'message'   => $msg,
				'succeeded' => $succeeded,
				'failed'    => $failed,
				'queued'    => $queued_more,
			)
		);
	}

	/**
	 * Handle the AJAX request to clear logs.
	 *
	 * @return mixed Result of ajax clear logs.
	 */
	public function ajax_clear_logs() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$wpdb->query( $wpdb->prepare( 'TRUNCATE TABLE %i', $wpdb->prefix . 'f2s_logs' ) );

		wp_send_json_success( array( 'message' => __( 'All sync logs cleared.', 'form2sheet' ) ) );
	}

	/**
	 * Handle the AJAX request to save general settings.
	 *
	 * @return mixed Result of ajax save general settings.
	 */
	public function ajax_save_general_settings() {
		check_ajax_referer( 'f2s_admin_nonce', 'nonce' );
		$this->authorize();

		$settings = array(
			'sync_mode'           => ( isset( $_POST['sync_mode'] ) && 'background' === $_POST['sync_mode'] ) ? 'background' : 'realtime',
			'date_format'         => isset( $_POST['date_format'] ) ? sanitize_text_field( wp_unslash( $_POST['date_format'] ) ) : 'd/m/Y h:i:s A',
			'max_retries'         => isset( $_POST['max_retries'] ) ? min( 10, max( 0, absint( $_POST['max_retries'] ) ) ) : 3,
			'log_retention_days'  => isset( $_POST['log_retention_days'] ) ? min( 365, max( 1, absint( $_POST['log_retention_days'] ) ) ) : 30,
			'delete_on_uninstall' => ( isset( $_POST['delete_on_uninstall'] ) && filter_var( wp_unslash( $_POST['delete_on_uninstall'] ), FILTER_VALIDATE_BOOLEAN ) ) ? 1 : 0, // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'show_forms_column'   => ( isset( $_POST['show_forms_column'] ) && filter_var( wp_unslash( $_POST['show_forms_column'] ), FILTER_VALIDATE_BOOLEAN ) ) ? 1 : 0, // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'show_gf_column'      => ( isset( $_POST['show_forms_column'] ) && filter_var( wp_unslash( $_POST['show_forms_column'] ), FILTER_VALIDATE_BOOLEAN ) ) ? 1 : 0, // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'show_sync_logs_tab'  => ( isset( $_POST['show_sync_logs_tab'] ) && filter_var( wp_unslash( $_POST['show_sync_logs_tab'] ), FILTER_VALIDATE_BOOLEAN ) ) ? 1 : 0, // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			'debug_mode'          => ( isset( $_POST['debug_mode'] ) && filter_var( wp_unslash( $_POST['debug_mode'] ), FILTER_VALIDATE_BOOLEAN ) ) ? 1 : 0, // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		);

		update_option( 'f2s_general_settings', $settings );
		wp_send_json_success(
			array(
				'message'  => __( 'Settings saved.', 'form2sheet' ),
				'settings' => $settings,
			)
		);
	}

	/**
	 * Apply sheet date formatting.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $source_plugin Form plugin slug.
	 * @param mixed $form_id Form ID.
	 * @param mixed $field_mapping Field mapping.
	 * @param mixed $date_format_override Date format override.
	 * @return mixed Result of apply sheet date formatting.
	 */
	private function apply_sheet_date_formatting( $account_id, $spreadsheet_id, $sheet_name, $source_plugin, $form_id, $field_mapping, $date_format_override = '' ) {
		if ( empty( $field_mapping ) || ! is_array( $field_mapping ) ) {
			return;
		}

		$form_fields    = F2S_Field_Mapper::get_form_fields( $source_plugin, $form_id );
		$date_only_keys = array();
		foreach ( $form_fields as $ff ) {
			if ( 'date' === $ff['type'] ) {
				$date_only_keys[] = (string) $ff['key'];
			}
		}

		$datetime_col_indices  = array();
		$date_only_col_indices = array();
		foreach ( $field_mapping as $col ) {
			if ( empty( $col['source_key'] ) ) {
				continue;
			}
			$source_key = (string) $col['source_key'];
			$col_idx    = isset( $col['column_index'] ) ? absint( $col['column_index'] ) : 0;
			if ( 'date_created' === $source_key ) {
				$datetime_col_indices[] = $col_idx;
			} elseif ( in_array( $source_key, $date_only_keys, true ) ) {
				$date_only_col_indices[] = $col_idx;
			}
		}

		if ( empty( $datetime_col_indices ) && empty( $date_only_col_indices ) ) {
			return;
		}

		$general     = get_option( 'f2s_general_settings', array() );
		$date_format = ! empty( $date_format_override )
			? $date_format_override
			: ( ! empty( $general['date_format'] ) ? $general['date_format'] : 'd/m/Y h:i:s A' );

		if ( ! empty( $datetime_col_indices ) ) {
			F2S_Google_Sheets::format_date_columns( $account_id, $spreadsheet_id, $sheet_name, $datetime_col_indices, $date_format );
		}
		if ( ! empty( $date_only_col_indices ) ) {
			F2S_Google_Sheets::format_date_columns( $account_id, $spreadsheet_id, $sheet_name, $date_only_col_indices, F2S_Field_Mapper::get_date_only_format( $date_format ) );
		}
	}

	/**
	 * Build the wp-admin form editor URL for a given form plugin and form ID.
	 *
	 * @param string $source_plugin Source plugin slug.
	 * @param int    $form_id       Form ID.
	 * @return string
	 */
	private function get_form_edit_url( $source_plugin, $form_id ) {
		$form_id = absint( $form_id );
		if ( ! $form_id ) {
			return '';
		}
		if ( 'gravityforms' === $source_plugin ) {
			return admin_url( 'admin.php?page=gf_edit_forms&id=' . $form_id );
		}
		if ( 'fluentform' === $source_plugin ) {
			return admin_url( 'admin.php?page=fluent_forms&route=editor&form_id=' . $form_id );
		}
		if ( 'cf7' === $source_plugin ) {
			return admin_url( 'admin.php?page=wpcf7&post=' . $form_id . '&action=edit' );
		}
		return '';
	}

	/**
	 * Build the wp-admin entries list URL for a given form plugin and form ID.
	 *
	 * @param string $source_plugin Source plugin slug.
	 * @param int    $form_id       Form ID.
	 * @return string
	 */
	private function get_form_entries_url( $source_plugin, $form_id ) {
		$form_id = absint( $form_id );
		if ( ! $form_id ) {
			return '';
		}
		if ( 'gravityforms' === $source_plugin ) {
			return admin_url( 'admin.php?page=gf_entries&id=' . $form_id );
		}
		if ( 'fluentform' === $source_plugin ) {
			return admin_url( 'admin.php?page=fluent_forms&route=entries&form_id=' . $form_id );
		}
		return '';
	}
}
