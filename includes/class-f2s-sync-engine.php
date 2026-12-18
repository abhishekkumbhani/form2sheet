<?php
/**
 * Unified Real-Time & Background Sync Engine across all Form2Sheet modules.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Sync_Engine
 */
class F2S_Sync_Engine {

	/**
	 * Singleton instance.
	 *
	 * @var F2S_Sync_Engine|null
	 */
	private static $instance = null;

	/**
	 * Per-request cache of active feeds per source+form.
	 *
	 * @var array
	 */
	private static $active_feeds_cache = array();

	/**
	 * Get singleton instance.
	 *
	 * @return F2S_Sync_Engine
	 */
	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	/**
	 * Constructor.
	 */
	private function __construct() {
		add_action( 'f2s_async_sync_entry', array( $this, 'process_async_entry' ), 10, 3 );
		add_action( 'f2s_process_sync_queue', array( $this, 'process_retry_queue' ) );
		add_action( 'f2s_cleanup_logs', array( $this, 'cleanup_old_logs' ) );
	}

	/**
	 * Handle a form submission from any enabled source module.
	 *
	 * @param string $source_plugin Source plugin slug.
	 * @param array  $entry         Normalized entry array (must include 'id').
	 * @param mixed  $form          Form object/array.
	 */
	public function handle_submission( $source_plugin, $entry, $form ) {
		if ( is_object( $form ) ) {
			$form_id = method_exists( $form, 'id' ) ? absint( $form->id() ) : ( isset( $form->id ) ? absint( $form->id ) : 0 );
		} else {
			$form_id = isset( $form['id'] ) ? absint( $form['id'] ) : 0;
		}
		$entry_id = isset( $entry['id'] ) ? absint( $entry['id'] ) : 0;

		if ( ! $form_id || ! $entry_id ) {
			return;
		}

		$feeds = self::get_active_feeds_for_form( $form_id, $source_plugin );
		if ( empty( $feeds ) ) {
			return;
		}

		$general   = get_option( 'f2s_general_settings', array() );
		$sync_mode = ! empty( $general['sync_mode'] ) ? $general['sync_mode'] : 'realtime';

		foreach ( $feeds as $feed ) {
			if ( ! self::is_condition_met( $feed, $form, $entry ) ) {
				self::insert_log(
					array(
						'feed_id'          => $feed['id'],
						'source_plugin'    => $source_plugin,
						'form_id'          => $form_id,
						'entry_id'         => $entry_id,
						'status'           => 'skipped',
						'action_type'      => 'skip',
						'attempts'         => 1,
						'payload'          => array(),
						'response_message' => __( 'Skipped: feed conditional logic did not match.', 'form2sheet' ),
					)
				);
				continue;
			}

			$feed_settings  = $feed['settings'];
			$effective_mode = ! empty( $feed_settings['sync_mode'] ) && 'inherit' !== $feed_settings['sync_mode']
				? $feed_settings['sync_mode']
				: $sync_mode;

			if ( 'background' === $effective_mode ) {
				$log_id = self::insert_log(
					array(
						'feed_id'          => $feed['id'],
						'source_plugin'    => $source_plugin,
						'form_id'          => $form_id,
						'entry_id'         => $entry_id,
						'status'           => 'pending',
						'action_type'      => 'append',
						'attempts'         => 0,
						'payload'          => array(),
						'response_message' => __( 'Queued for background sync.', 'form2sheet' ),
					)
				);

				wp_schedule_single_event( time(), 'f2s_async_sync_entry', array( (int) $feed['id'], (int) $entry_id, (int) $log_id ) );
			} else {
				$this->sync_entry_to_feed( $feed, $form, $entry );
			}
		}
	}

	/**
	 * Process a single entry asynchronously via WP-Cron.
	 *
	 * @param int      $feed_id  Feed ID.
	 * @param int      $entry_id Entry ID.
	 * @param int|null $log_id   Optional pending log ID.
	 */
	public function process_async_entry( $feed_id, $entry_id, $log_id = null ) {
		$existing_log_id = $log_id ? absint( $log_id ) : null;
		$feed            = self::get_feed( $feed_id );

		if ( ! $feed || empty( $feed['is_active'] ) ) {
			if ( $existing_log_id ) {
				$src = ( $feed && ! empty( $feed['source_plugin'] ) ) ? $feed['source_plugin'] : 'gravityforms';
				$fid = ( $feed && ! empty( $feed['form_id'] ) ) ? (int) $feed['form_id'] : 0;
				self::record_sync_result( absint( $feed_id ), $src, $fid, absint( $entry_id ), 'skipped', 'skip', array(), __( 'Skipped: feed is inactive or deleted.', 'form2sheet' ), 0, microtime( true ), $existing_log_id );
			}
			return;
		}

		$source_plugin = $feed['source_plugin'];
		$adapter       = F2S_Module_Manager::instance()->get_adapter( $source_plugin );
		if ( ! $adapter || ! $adapter->is_plugin_active() ) {
			return;
		}

		$entry = $adapter->get_entry( $entry_id );
		if ( ! $entry ) {
			if ( $existing_log_id ) {
				self::record_sync_result( $feed['id'], $source_plugin, $feed['form_id'], absint( $entry_id ), 'failed', 'append', array(), __( 'Entry not found for background sync.', 'form2sheet' ), 0, microtime( true ), $existing_log_id );
			}
			return;
		}

		$form = $adapter->get_form( $feed['form_id'] );
		if ( ! $form ) {
			if ( $existing_log_id ) {
				self::record_sync_result( $feed['id'], $source_plugin, $feed['form_id'], absint( $entry_id ), 'failed', 'append', array(), __( 'Form not found for background sync.', 'form2sheet' ), 0, microtime( true ), $existing_log_id );
			}
			return;
		}

		$this->sync_entry_to_feed( $feed, $form, $entry, $existing_log_id );
	}

	/**
	 * Execute sync of an entry to a Google Sheet feed.
	 *
	 * @param array      $feed            Feed record.
	 * @param mixed      $form            Form object/array.
	 * @param array      $entry           Normalized entry array.
	 * @param int|null   $existing_log_id     Optional log ID to update on retry.
	 * @param array|null $override_row_values Optional pre-built row values (for stateless form retries).
	 * @return array
	 */
	public function sync_entry_to_feed( $feed, $form, $entry, $existing_log_id = null, $override_row_values = null ) {
		$start_time    = microtime( true );
		$source_plugin = ! empty( $feed['source_plugin'] ) ? $feed['source_plugin'] : 'gravityforms';
		$form_id       = (int) $feed['form_id'];
		$entry_id      = isset( $entry['id'] ) ? absint( $entry['id'] ) : 0;
		$row_values    = is_array( $override_row_values ) ? array_values( $override_row_values ) : F2S_Field_Mapper::build_row_values( $feed, $form, $entry );
		$settings      = $feed['settings'];

		if ( empty( $row_values ) ) {
			$msg = __( 'No mapped fields configured for this feed.', 'form2sheet' );
			self::record_sync_result( $feed['id'], $source_plugin, $form_id, $entry_id, 'failed', 'append', $row_values, $msg, 0, $start_time, $existing_log_id );
			return array(
				'success' => false,
				'message' => $msg,
			);
		}

		$dup_mode  = ! empty( $settings['duplicate_mode'] ) ? $settings['duplicate_mode'] : 'allow';
		$dup_col   = isset( $settings['duplicate_column_index'] ) ? (int) $settings['duplicate_column_index'] : -1;
		$input_opt = ! empty( $settings['value_input_option'] ) ? $settings['value_input_option'] : 'USER_ENTERED';
		$action    = 'append';
		$result    = null;

		if ( 'allow' !== $dup_mode && $dup_col >= 0 && isset( $row_values[ $dup_col ] ) && '' !== (string) $row_values[ $dup_col ] ) {
			$existing_row = F2S_Google_Sheets::find_row_by_column_value(
				$feed['account_id'],
				$feed['spreadsheet_id'],
				$feed['sheet_name'],
				$dup_col,
				$row_values[ $dup_col ]
			);

			if ( is_wp_error( $existing_row ) ) {
				$msg = $existing_row->get_error_message();
				self::record_sync_result( $feed['id'], $source_plugin, $form_id, $entry_id, 'failed', 'lookup', $row_values, $msg, 0, $start_time, $existing_log_id );
				return array(
					'success' => false,
					'message' => $msg,
				);
			}

			if ( false !== $existing_row && $existing_row > 1 ) {
				if ( 'skip' === $dup_mode ) {
					$msg = sprintf(
						/* translators: %d: Row number */
						__( 'Duplicate detected at row %d. Skipped per feed settings.', 'form2sheet' ),
						$existing_row
					);
					self::record_sync_result( $feed['id'], $source_plugin, $form_id, $entry_id, 'skipped', 'skip', $row_values, $msg, $existing_row, $start_time, $existing_log_id );
					return array(
						'success'    => true,
						'skipped'    => true,
						'message'    => $msg,
						'row_number' => $existing_row,
					);
				}

				if ( 'update' === $dup_mode ) {
					$action = 'update';
					$result = F2S_Google_Sheets::update_row(
						$feed['account_id'],
						$feed['spreadsheet_id'],
						$feed['sheet_name'],
						$existing_row,
						$row_values,
						$input_opt
					);
				}
			}
		}

		if ( null === $result ) {
			$result = F2S_Google_Sheets::append_row(
				$feed['account_id'],
				$feed['spreadsheet_id'],
				$feed['sheet_name'],
				$row_values,
				$input_opt
			);
		}

		$adapter = F2S_Module_Manager::instance()->get_adapter( $source_plugin );

		if ( is_wp_error( $result ) ) {
			$msg = $result->get_error_message();
			self::record_sync_result( $feed['id'], $source_plugin, $form_id, $entry_id, 'failed', $action, $row_values, $msg, 0, $start_time, $existing_log_id );
			if ( $adapter ) {
				$adapter->add_entry_note( $entry_id, sprintf( 'Form2Sheet (%s) failed: %s', $feed['name'], $msg ) );
			}
			return array(
				'success' => false,
				'message' => $msg,
			);
		}

		$row_num = isset( $result['row_number'] ) ? (int) $result['row_number'] : 0;
		$msg     = sprintf(
			/* translators: 1: Sheet name, 2: Row number */
			__( 'Synced to "%1$s" (Row %2$d)', 'form2sheet' ),
			$feed['sheet_name'],
			$row_num
		);

		self::record_sync_result( $feed['id'], $source_plugin, $form_id, $entry_id, 'synced', $action, $row_values, $msg, $row_num, $start_time, $existing_log_id );
		if ( $adapter ) {
			$adapter->add_entry_note( $entry_id, sprintf( 'Form2Sheet (%s): %s', $feed['name'], $msg ) );
		}

		return array(
			'success'    => true,
			'message'    => $msg,
			'row_number' => $row_num,
		);
	}

	/**
	 * Retry a failed log record, falling back to its stored row payload for stateless forms (e.g. CF7).
	 *
	 * @param array $log Row from wp_f2s_logs.
	 * @return array
	 */
	public function retry_log_record( $log ) {
		$log_id  = isset( $log['id'] ) ? absint( $log['id'] ) : 0;
		$feed    = ! empty( $log['feed_id'] ) ? self::get_feed( $log['feed_id'] ) : null;
		$adapter = $feed ? F2S_Module_Manager::instance()->get_adapter( $feed['source_plugin'] ) : null;
		$entry   = ( $adapter && ! empty( $log['entry_id'] ) ) ? $adapter->get_entry( $log['entry_id'] ) : null;
		$form    = ( $adapter && $feed ) ? $adapter->get_form( $feed['form_id'] ) : null;

		if ( $feed && $form && $entry ) {
			return $this->sync_entry_to_feed( $feed, $form, $entry, $log_id );
		}

		$payload = ! empty( $log['payload'] ) ? json_decode( (string) $log['payload'], true ) : null;
		if ( $feed && is_array( $payload ) && ! empty( $payload ) ) {
			$fallback_entry = array( 'id' => isset( $log['entry_id'] ) ? absint( $log['entry_id'] ) : 0 );
			return $this->sync_entry_to_feed( $feed, $form, $fallback_entry, $log_id, $payload );
		}

		return array(
			'success' => false,
			'message' => __( 'Associated feed, form, or entry no longer exists.', 'form2sheet' ),
		);
	}

	/**
	 * Process pending/failed retry queue via WP-Cron.
	 */
	public function process_retry_queue() {
		if ( get_transient( 'f2s_retry_queue_lock' ) ) {
			return;
		}
		set_transient( 'f2s_retry_queue_lock', 1, 55 );

		global $wpdb;
		$logs_table   = $wpdb->prefix . 'f2s_logs';
		$general      = get_option( 'f2s_general_settings', array() );
		$max_retry    = isset( $general['max_retries'] ) ? absint( $general['max_retries'] ) : 3;
		$stale_cutoff = gmdate( 'Y-m-d H:i:s', time() - 120 );

		// Only retry failed rows or stale pending rows (>120s old) so immediate async cron jobs are never duplicated.
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$items = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT id, feed_id, source_plugin, entry_id, payload, attempts FROM %i WHERE ( status = 'failed' OR ( status = 'pending' AND updated_at < %s ) ) AND attempts < %d AND entry_id > 0 ORDER BY id ASC LIMIT 25",
				$logs_table,
				$stale_cutoff,
				$max_retry
			),
			ARRAY_A
		);

		if ( empty( $items ) ) {
			delete_transient( 'f2s_retry_queue_lock' );
			return;
		}

		foreach ( $items as $item ) {
			$log_id = (int) $item['id'];
			$feed   = self::get_feed( $item['feed_id'] );
			if ( ! $feed || empty( $feed['is_active'] ) ) {
				// Mark inactive/deleted feed logs as permanently failed so they do not starve newer queue items.
				// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
				$wpdb->update(
					$logs_table,
					array(
						'status'     => 'failed',
						'attempts'   => $max_retry,
						'message'    => __( 'Integration feed is inactive or deleted.', 'form2sheet' ),
						'updated_at' => current_time( 'mysql', true ),
					),
					array( 'id' => $log_id ),
					array( '%s', '%d', '%s', '%s' ),
					array( '%d' )
				);
				continue;
			}

			$adapter = F2S_Module_Manager::instance()->get_adapter( $feed['source_plugin'] );
			if ( ! $adapter || ! $adapter->is_plugin_active() ) {
				// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
				$wpdb->update(
					$logs_table,
					array(
						'status'     => 'failed',
						'attempts'   => (int) $item['attempts'] + 1,
						'message'    => __( 'Source form plugin is inactive.', 'form2sheet' ),
						'updated_at' => current_time( 'mysql', true ),
					),
					array( 'id' => $log_id ),
					array( '%s', '%d', '%s', '%s' ),
					array( '%d' )
				);
				continue;
			}

			$res = $this->retry_log_record( $item );
			if ( empty( $res['success'] ) && __( 'Associated feed, form, or entry no longer exists.', 'form2sheet' ) === $res['message'] ) {
				// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
				$wpdb->update(
					$logs_table,
					array(
						'status'     => 'failed',
						'attempts'   => $max_retry,
						'message'    => $res['message'],
						'updated_at' => current_time( 'mysql', true ),
					),
					array( 'id' => $log_id ),
					array( '%s', '%d', '%s', '%s' ),
					array( '%d' )
				);
			}
		}

		delete_transient( 'f2s_retry_queue_lock' );
	}

	/**
	 * Cleanup logs older than configured retention days.
	 */
	public function cleanup_old_logs() {
		global $wpdb;
		$general = get_option( 'f2s_general_settings', array() );
		$days    = isset( $general['log_retention_days'] ) ? absint( $general['log_retention_days'] ) : 30;

		if ( $days <= 0 ) {
			return;
		}

		$cutoff = gmdate( 'Y-m-d H:i:s', time() - ( $days * DAY_IN_SECONDS ) );
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$wpdb->query(
			$wpdb->prepare(
				'DELETE FROM %i WHERE created_at < %s',
				$wpdb->prefix . 'f2s_logs',
				$cutoff
			)
		);
	}

	/**
	 * Evaluate conditional logic for a feed against an entry via the source module.
	 *
	 * @param array $feed  Feed record.
	 * @param mixed $form  Form object/array.
	 * @param array $entry Normalized entry array.
	 * @return bool
	 */
	public static function is_condition_met( $feed, $form, $entry ) {
		$source_plugin = ! empty( $feed['source_plugin'] ) ? $feed['source_plugin'] : 'gravityforms';
		$adapter       = F2S_Module_Manager::instance()->get_adapter( $source_plugin );
		if ( ! $adapter ) {
			return true;
		}
		return $adapter->evaluate_conditional_logic( $feed, $form, $entry );
	}

	/**
	 * Get all active feeds for a given form ID and source plugin.
	 *
	 * @param int    $form_id       Form ID.
	 * @param string $source_plugin Source plugin slug.
	 * @return array
	 */
	public static function get_active_feeds_for_form( $form_id, $source_plugin = 'gravityforms' ) {
		$form_id       = absint( $form_id );
		$source_plugin = sanitize_key( $source_plugin );
		$cache_key     = $source_plugin . ':' . $form_id;

		if ( isset( self::$active_feeds_cache[ $cache_key ] ) ) {
			return self::$active_feeds_cache[ $cache_key ];
		}

		global $wpdb;
		$table = $wpdb->prefix . 'f2s_feeds';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$rows = $wpdb->get_results(
			$wpdb->prepare( 'SELECT * FROM %i WHERE source_plugin = %s AND form_id = %d AND is_active = 1 ORDER BY id ASC', $table, $source_plugin, $form_id ),
			ARRAY_A
		);

		self::$active_feeds_cache[ $cache_key ] = array_map( array( __CLASS__, 'hydrate_feed' ), is_array( $rows ) ? $rows : array() );
		return self::$active_feeds_cache[ $cache_key ];
	}

	/**
	 * Get a single feed by ID.
	 *
	 * @param int $feed_id Feed ID.
	 * @return array|null
	 */
	public static function get_feed( $feed_id ) {
		global $wpdb;
		$table = $wpdb->prefix . 'f2s_feeds';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$row = $wpdb->get_row(
			$wpdb->prepare( 'SELECT * FROM %i WHERE id = %d LIMIT 1', $table, absint( $feed_id ) ),
			ARRAY_A
		);

		return $row ? self::hydrate_feed( $row ) : null;
	}

	/**
	 * Decode JSON columns on a feed row.
	 *
	 * @param array $row Raw DB row.
	 * @return array
	 */
	public static function hydrate_feed( $row ) {
		$row['id']                = (int) $row['id'];
		$row['source_plugin']     = ! empty( $row['source_plugin'] ) ? sanitize_key( $row['source_plugin'] ) : 'gravityforms';
		$row['form_id']           = (int) $row['form_id'];
		$row['account_id']        = (int) $row['account_id'];
		$row['is_active']         = (int) $row['is_active'];
		$row['total_synced']      = (int) $row['total_synced'];
		$row['total_failed']      = (int) $row['total_failed'];
		$row['field_mapping']     = json_decode( (string) $row['field_mapping'], true );
		$row['conditional_logic'] = json_decode( (string) $row['conditional_logic'], true );
		$row['settings']          = json_decode( (string) $row['settings'], true );
		$row['field_mapping']     = is_array( $row['field_mapping'] ) ? $row['field_mapping'] : array();
		$row['conditional_logic'] = is_array( $row['conditional_logic'] ) ? $row['conditional_logic'] : array();
		$row['settings']          = is_array( $row['settings'] ) ? $row['settings'] : array();
		return $row;
	}

	/**
	 * Record sync result.
	 *
	 * @param mixed $feed_id Feed id.
	 * @param mixed $source_plugin Form plugin slug.
	 * @param mixed $form_id Form ID.
	 * @param mixed $entry_id Entry ID.
	 * @param mixed $status Status.
	 * @param mixed $action Action.
	 * @param mixed $payload Payload.
	 * @param mixed $message Message to store.
	 * @param mixed $row_number Row number.
	 * @param mixed $start_time Start time.
	 * @param mixed $log_id Log id.
	 * @return mixed Result of record sync result.
	 */
	private static function record_sync_result( $feed_id, $source_plugin, $form_id, $entry_id, $status, $action, $payload, $message, $row_number, $start_time, $log_id = null ) {
		global $wpdb;

		$duration_ms = (int) round( ( microtime( true ) - $start_time ) * 1000 );
		$logs_table  = $wpdb->prefix . 'f2s_logs';
		$feeds_table = $wpdb->prefix . 'f2s_feeds';
		$now         = current_time( 'mysql', true );

		if ( $log_id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$wpdb->query(
				$wpdb->prepare(
					'UPDATE %i SET status = %s, action_type = %s, attempts = attempts + 1, row_number = %d, payload = %s, response_message = %s, duration_ms = %d, updated_at = %s WHERE id = %d',
					$logs_table,
					$status,
					$action,
					$row_number,
					wp_json_encode( $payload ),
					$message,
					$duration_ms,
					$now,
					absint( $log_id )
				)
			);
		} else {
			self::insert_log(
				array(
					'feed_id'          => $feed_id,
					'source_plugin'    => $source_plugin,
					'form_id'          => $form_id,
					'entry_id'         => $entry_id,
					'status'           => $status,
					'action_type'      => $action,
					'attempts'         => 1,
					'row_number'       => $row_number,
					'payload'          => $payload,
					'response_message' => $message,
					'duration_ms'      => $duration_ms,
				)
			);
		}

		if ( 'synced' === $status ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$wpdb->query(
				$wpdb->prepare(
					'UPDATE %i SET total_synced = total_synced + 1, last_synced_at = %s, updated_at = %s WHERE id = %d',
					$feeds_table,
					$now,
					$now,
					absint( $feed_id )
				)
			);
		} elseif ( 'failed' === $status ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$wpdb->query(
				$wpdb->prepare(
					'UPDATE %i SET total_failed = total_failed + 1, updated_at = %s WHERE id = %d',
					$feeds_table,
					$now,
					absint( $feed_id )
				)
			);
		}
	}

	/**
	 * Insert log.
	 *
	 * @param mixed $data Data.
	 * @return mixed Result of insert log.
	 */
	public static function insert_log( $data ) {
		global $wpdb;
		$now = current_time( 'mysql', true );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
		$wpdb->insert(
			$wpdb->prefix . 'f2s_logs',
			array(
				'feed_id'          => absint( $data['feed_id'] ),
				'source_plugin'    => ! empty( $data['source_plugin'] ) ? sanitize_key( $data['source_plugin'] ) : 'gravityforms',
				'form_id'          => absint( $data['form_id'] ),
				'entry_id'         => absint( $data['entry_id'] ),
				'status'           => sanitize_key( $data['status'] ),
				'action_type'      => sanitize_key( $data['action_type'] ),
				'attempts'         => isset( $data['attempts'] ) ? absint( $data['attempts'] ) : 1,
				'row_number'       => isset( $data['row_number'] ) ? absint( $data['row_number'] ) : 0,
				'payload'          => wp_json_encode( isset( $data['payload'] ) ? $data['payload'] : array() ),
				'response_message' => sanitize_text_field( (string) $data['response_message'] ),
				'duration_ms'      => isset( $data['duration_ms'] ) ? absint( $data['duration_ms'] ) : 0,
				'created_at'       => $now,
				'updated_at'       => $now,
			)
		);

		return (int) $wpdb->insert_id;
	}
}
