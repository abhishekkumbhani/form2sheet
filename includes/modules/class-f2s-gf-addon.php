<?php
/**
 * Gravity Forms Add-On Framework integration for Form2Sheet.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! class_exists( 'GFForms' ) ) {
	return;
}

GFForms::include_feed_addon_framework();

/**
 * Class F2S_GF_AddOn
 */
class F2S_GF_AddOn extends GFFeedAddOn {

	/**
	 * Current Form2Sheet plugin version.
	 *
	 * @var string
	 */
	protected $_version = F2S_VERSION; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework API property.
	/**
	 * Minimum supported Gravity Forms version.
	 *
	 * @var string
	 */
	protected $_min_gravityforms_version = '2.5'; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework API property.
	/**
	 * Gravity Forms add-on slug.
	 *
	 * @var string
	 */
	protected $_slug = 'form2sheet'; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework API property.
	/**
	 * Plugin path used by the Gravity Forms add-on framework.
	 *
	 * @var string
	 */
	protected $_path = 'form2sheet/form2sheet.php'; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework API property.
	/**
	 * Absolute plugin path used by the Gravity Forms add-on framework.
	 *
	 * @var string
	 */
	protected $_full_path = F2S_PLUGIN_FILE; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework API property.
	/**
	 * Add-on title displayed in Gravity Forms.
	 *
	 * @var string
	 */
	protected $_title = 'Form2Sheet'; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework API property.
	/**
	 * Short add-on title displayed in Gravity Forms.
	 *
	 * @var string
	 */
	protected $_short_title = 'Form2Sheet'; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework API property.

	/**
	 * Singleton instance required by the Gravity Forms add-on framework.
	 *
	 * @var F2S_GF_AddOn|null
	 */
	private static $_instance = null; // phpcs:ignore PSR2.Classes.PropertyDeclaration.Underscore -- Gravity Forms add-on framework convention.
	/**
	 * Cache of synced entries grouped by form ID.
	 *
	 * @var array
	 */
	private static $synced_entries_by_form = array();

	/**
	 * Get instance.
	 *
	 * @return mixed Result of get instance.
	 */
	public static function get_instance() {
		if ( null === self::$_instance ) {
			self::$_instance = new self();
		}
		return self::$_instance;
	}

	/**
	 * Whether the add-on admin hooks have been registered.
	 *
	 * @var bool
	 */
	private static $admin_hooks_registered = false;

	/**
	 * Init admin.
	 *
	 * @return mixed Result of init admin.
	 */
	public function init_admin() {
		parent::init_admin();
		self::register_admin_hooks();
	}

	/**
	 * Register Gravity Forms admin list/entry hooks idempotently (independent of gform_loaded timing).
	 */
	public static function register_admin_hooks() {
		if ( self::$admin_hooks_registered ) {
			return;
		}
		self::$admin_hooks_registered = true;

		$inst = self::get_instance();
		add_filter( 'gform_entry_detail_meta_boxes', array( $inst, 'register_entry_meta_box' ), 10, 3 );
		add_filter( 'gform_preview_form_link', array( $inst, 'append_google_sheet_toolbar_button' ) );
		add_filter( 'gform_entry_list_columns', array( $inst, 'add_entry_list_sync_column' ), 10, 2 );
		add_filter( 'gform_entries_field_value', array( $inst, 'render_entry_list_sync_value' ), 10, 4 );
		add_action( 'admin_head', array( $inst, 'print_entry_list_column_styles' ) );

		if ( F2S_Module_Manager::show_forms_list_column() ) {
			add_filter( 'gform_form_list_columns', array( $inst, 'add_form_list_column' ) );
			add_action( 'gform_form_list_column_f2s_sheets', array( $inst, 'render_form_list_column' ) );
		}
	}

	/**
	 * Print entry list column styles.
	 *
	 * @return mixed Result of print entry list column styles.
	 */
	public function print_entry_list_column_styles() {
		if ( ! is_admin() ) {
			return;
		}
		$page = rgget( 'page' );
		if ( 'gf_entries' === $page ) {
			echo '<style>.wp-list-table .column-f2s_sheet_sync{text-align:center !important;width:96px;vertical-align:middle;}</style>';
		} elseif ( 'gf_edit_forms' === $page && ! rgget( 'id' ) ) {
			echo '<style>.wp-list-table th.column-f2s_sheets,.wp-list-table td.column-f2s_sheets{width:140px;min-width:128px;max-width:140px;white-space:nowrap;box-sizing:border-box;}.wp-list-table td.column-f2s_sheets{vertical-align:top;}</style>';
		}
	}

	/**
	 * Add entry list sync column.
	 *
	 * @param mixed $table_columns Table columns.
	 * @param mixed $form_id Form ID.
	 * @return mixed Result of add entry list sync column.
	 */
	public function add_entry_list_sync_column( $table_columns, $form_id ) {
		$feeds = F2S_Sync_Engine::get_active_feeds_for_form( absint( $form_id ), 'gravityforms' );
		if ( empty( $feeds ) ) {
			return $table_columns;
		}

		$updated  = array();
		$inserted = false;
		foreach ( $table_columns as $key => $label ) {
			if ( 'column_selector' === $key ) {
				$updated['f2s_sheet_sync'] = esc_html__( 'Sheet Sync', 'form2sheet' );
				$inserted                  = true;
			}
			$updated[ $key ] = $label;
		}

		if ( ! $inserted ) {
			$updated['f2s_sheet_sync'] = esc_html__( 'Sheet Sync', 'form2sheet' );
		}

		return $updated;
	}

	/**
	 * Render entry list sync value.
	 *
	 * @param mixed $value Value to process.
	 * @param mixed $form_id Form ID.
	 * @param mixed $field_id Field id.
	 * @param mixed $entry Form submission entry.
	 * @return mixed Result of render entry list sync value.
	 */
	public function render_entry_list_sync_value( $value, $form_id, $field_id, $entry ) {
		if ( 'f2s_sheet_sync' !== $field_id ) {
			return $value;
		}

		$form_id  = absint( $form_id );
		$entry_id = isset( $entry['id'] ) ? absint( $entry['id'] ) : 0;

		if ( ! isset( self::$synced_entries_by_form[ $form_id ] ) ) {
			global $wpdb;
			$logs_table = $wpdb->prefix . 'f2s_logs';
			// Preload the most recent 500 synced entry IDs to keep memory bounded on high-volume forms.
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$synced_ids                               = $wpdb->get_col(
				$wpdb->prepare(
					"SELECT DISTINCT entry_id FROM %i WHERE source_plugin = 'gravityforms' AND form_id = %d AND status = 'synced' AND entry_id > 0 ORDER BY entry_id DESC LIMIT 500",
					$logs_table,
					$form_id
				)
			);
			$clean_ids                                = array_map( 'absint', (array) $synced_ids );
			self::$synced_entries_by_form[ $form_id ] = array(
				'map'     => array_flip( $clean_ids ),
				'min_id'  => ! empty( $clean_ids ) ? min( $clean_ids ) : 0,
				'bounded' => count( $clean_ids ) >= 500,
			);
		}

		$cache     = self::$synced_entries_by_form[ $form_id ];
		$is_synced = isset( $cache['map'][ $entry_id ] );
		if ( ! $is_synced && $entry_id > 0 && ! empty( $cache['bounded'] ) && $entry_id < $cache['min_id'] ) {
			global $wpdb;
			$logs_table = $wpdb->prefix . 'f2s_logs';
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$is_synced = (bool) $wpdb->get_var(
				$wpdb->prepare(
					"SELECT 1 FROM %i WHERE source_plugin = 'gravityforms' AND form_id = %d AND entry_id = %d AND status = 'synced' LIMIT 1",
					$logs_table,
					$form_id,
					$entry_id
				)
			);
		}

		if ( $is_synced ) {
			return '<div style="display:flex;justify-content:center;align-items:center;"><span title="' . esc_attr__( 'Synced to Google Sheets', 'form2sheet' ) . '" aria-label="' . esc_attr__( 'Synced', 'form2sheet' ) . '" style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:#ecfdf5;border:1px solid #a7f3d0;color:#059669;">'
				. '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>'
				. '</span></div>';
		}

		return '<div style="display:flex;justify-content:center;align-items:center;"><span title="' . esc_attr__( 'Not synced to Google Sheets', 'form2sheet' ) . '" aria-label="' . esc_attr__( 'Not synced', 'form2sheet' ) . '" style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:#fef2f2;border:1px solid #fecaca;color:#dc2626;">'
			. '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
			. '</span></div>';
	}

	/**
	 * Append google sheet toolbar button.
	 *
	 * @param mixed $preview_link Preview link.
	 * @return mixed Result of append google sheet toolbar button.
	 */
	public function append_google_sheet_toolbar_button( $preview_link ) {
		if ( ! is_admin() || ( ! current_user_can( 'manage_options' ) && ! current_user_can( 'gravityforms_edit_forms' ) ) ) {
			return $preview_link;
		}

		$form_id = absint( rgget( 'id' ) );
		if ( ! $form_id ) {
			$decoded_link = html_entity_decode( (string) $preview_link, ENT_QUOTES, 'UTF-8' );
			if ( preg_match( '/[?&]id=(\d+)/', $decoded_link, $matches ) ) {
				$form_id = absint( $matches[1] );
			}
		}

		if ( ! $form_id ) {
			return $preview_link;
		}

		$feeds = F2S_Sync_Engine::get_active_feeds_for_form( $form_id, 'gravityforms' );
		if ( empty( $feeds ) ) {
			return $preview_link;
		}

		$unique_sheets = array();
		foreach ( $feeds as $feed ) {
			$key = ( ! empty( $feed['spreadsheet_id'] ) ? $feed['spreadsheet_id'] : '' ) . '|' . ( ! empty( $feed['sheet_name'] ) ? $feed['sheet_name'] : '' );
			if ( ! empty( $feed['spreadsheet_id'] ) && ! isset( $unique_sheets[ $key ] ) ) {
				$unique_sheets[ $key ] = $feed;
			}
		}

		if ( empty( $unique_sheets ) ) {
			return $preview_link;
		}

		$buttons_html = '';
		$multi        = count( $unique_sheets ) > 1;
		foreach ( array_slice( $unique_sheets, 0, 3 ) as $feed ) {
			$has_gid   = isset( $feed['settings']['sheet_gid'] ) && '' !== (string) $feed['settings']['sheet_gid'];
			$sheet_url = 'https://docs.google.com/spreadsheets/d/' . rawurlencode( $feed['spreadsheet_id'] ) . '/edit' . ( $has_gid ? '#gid=' . rawurlencode( (string) $feed['settings']['sheet_gid'] ) : '' );
			$tooltip   = ! empty( $feed['spreadsheet_name'] )
				? sprintf(
					/* translators: %s: Spreadsheet title */
					__( 'Open connected Google Sheet: %s', 'form2sheet' ),
					$feed['spreadsheet_name']
				)
				: __( 'Open connected Google Sheet', 'form2sheet' );

			$btn_label = $multi && ! empty( $feed['spreadsheet_name'] )
				? mb_strimwidth( $feed['spreadsheet_name'], 0, 22, '…' )
				: __( 'Open Google Sheet', 'form2sheet' );

			$buttons_html .= sprintf(
				'<a href="%s" class="gform-button gform-button--white gform-button--icon-leading" target="_blank" rel="noopener noreferrer" title="%s" style="margin-right:8px;display:inline-flex;align-items:center;gap:6px;">'
				. '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>'
				. '<span>%s</span>'
				. '</a>',
				esc_url( $sheet_url ),
				esc_attr( $tooltip ),
				esc_html( $btn_label )
			);
		}

		return $buttons_html . $preview_link;
	}

	/**
	 * Add form list column.
	 *
	 * @param mixed $columns Columns.
	 * @return mixed Result of add form list column.
	 */
	public function add_form_list_column( $columns ) {
		$columns['f2s_sheets'] = esc_html__( 'Sheet Integration', 'form2sheet' );
		return $columns;
	}

	/**
	 * Render form list column.
	 *
	 * @param mixed $item Item.
	 * @return mixed Result of render form list column.
	 */
	public function render_form_list_column( $item ) {
		$counts  = F2S_Module_Manager::get_form_feed_counts( 'gravityforms' );
		$form_id = isset( $item->id ) ? absint( $item->id ) : 0;
		$count   = isset( $counts[ $form_id ] ) ? $counts[ $form_id ] : 0;

		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Escaped inside render_status_badge_html().
		echo F2S_Module_Manager::render_status_badge_html( 'gravityforms', $form_id, $count );
	}

	/**
	 * Register entry meta box.
	 *
	 * @param mixed $meta_boxes Meta boxes.
	 * @param mixed $entry Form submission entry.
	 * @param mixed $form Form definition.
	 * @return mixed Result of register entry meta box.
	 */
	public function register_entry_meta_box( $meta_boxes, $entry, $form ) {
		if ( ! current_user_can( 'manage_options' ) && ! current_user_can( 'gravityforms_edit_forms' ) ) {
			return $meta_boxes;
		}

		$meta_boxes['f2s_google_sheets'] = array(
			'title'    => esc_html__( 'Form2Sheet (Google Sheets)', 'form2sheet' ),
			'callback' => array( $this, 'render_entry_meta_box' ),
			'context'  => 'side',
		);

		return $meta_boxes;
	}

	/**
	 * Render entry meta box.
	 *
	 * @param mixed $args Args.
	 * @return mixed Result of render entry meta box.
	 */
	public function render_entry_meta_box( $args ) {
		global $wpdb;

		$entry    = isset( $args['entry'] ) ? $args['entry'] : array();
		$form     = isset( $args['form'] ) ? $args['form'] : array();
		$entry_id = isset( $entry['id'] ) ? absint( $entry['id'] ) : 0;
		$form_id  = isset( $form['id'] ) ? absint( $form['id'] ) : 0;

		$feeds = F2S_Sync_Engine::get_active_feeds_for_form( $form_id, 'gravityforms' );

		$logs_table = $wpdb->prefix . 'f2s_logs';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$entry_logs = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT l.feed_id, l.status, l.row_number, l.response_message, l.created_at FROM %i l WHERE l.source_plugin = 'gravityforms' AND l.entry_id = %d ORDER BY l.id DESC",
				$logs_table,
				$entry_id
			),
			ARRAY_A
		);

		$latest_by_feed = array();
		foreach ( (array) $entry_logs as $log ) {
			$fid = (int) $log['feed_id'];
			if ( ! isset( $latest_by_feed[ $fid ] ) ) {
				$latest_by_feed[ $fid ] = $log;
			}
		}

		$nonce    = wp_create_nonce( 'f2s_admin_nonce' );
		$logs_url = admin_url( 'admin.php?page=form2sheet&tab=logs' );
		?>
		<div id="f2s-entry-metabox" style="font-size:13px;">
			<div id="f2s-entry-status-list">
				<?php if ( empty( $feeds ) ) : ?>
					<p style="margin:0 0 12px;color:#64748b;">
						<?php esc_html_e( 'No active Google Sheets integration is configured for this form.', 'form2sheet' ); ?>
					</p>
				<?php else : ?>
					<?php foreach ( $feeds as $feed ) : ?>
						<?php
						$log       = isset( $latest_by_feed[ $feed['id'] ] ) ? $latest_by_feed[ $feed['id'] ] : null;
						$sheet_url = 'https://docs.google.com/spreadsheets/d/' . rawurlencode( $feed['spreadsheet_id'] );
						?>
						<?php if ( $log && 'synced' === $log['status'] ) : ?>
							<div style="background:#6b9b2d;color:#fff;padding:12px;border-radius:4px;margin-bottom:10px;line-height:1.45;">
								<div style="font-weight:600;">
									<?php
									/* translators: %s: Spreadsheet title */
									$added_text = sprintf( __( 'Added to %s', 'form2sheet' ), $feed['spreadsheet_name'] );
									?>
									&#10004; <?php echo esc_html( $added_text ); ?>
									<?php if ( ! empty( $log['row_number'] ) ) : ?>
										<?php
										/* translators: %d: Google Sheet row number */
										$row_text = sprintf( __( 'Row %d', 'form2sheet' ), (int) $log['row_number'] );
										?>
										<span style="opacity:0.9;font-weight:400;">(<?php echo esc_html( $row_text ); ?>)</span>
									<?php endif; ?>
								</div>
								<div style="margin-top:4px;word-break:break-all;">
									<a href="<?php echo esc_url( $sheet_url ); ?>" target="_blank" rel="noopener noreferrer" style="color:#fff;text-decoration:underline;">
										<?php echo esc_html( $feed['spreadsheet_id'] ); ?>
									</a>
								</div>
							</div>
						<?php elseif ( $log && 'failed' === $log['status'] ) : ?>
							<div style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 12px;border-radius:4px;margin-bottom:10px;">
								<strong><?php echo esc_html( $feed['name'] ); ?>:</strong>
								<?php echo esc_html( $log['response_message'] ); ?>
							</div>
						<?php else : ?>
							<div style="background:#f8fafc;border:1px solid #e2e8f0;color:#475569;padding:10px 12px;border-radius:4px;margin-bottom:10px;">
								<strong><?php echo esc_html( $feed['name'] ); ?>:</strong>
								<?php esc_html_e( 'Not synced yet.', 'form2sheet' ); ?>
							</div>
						<?php endif; ?>
					<?php endforeach; ?>
				<?php endif; ?>
			</div>

			<div id="f2s-entry-feedback" style="display:none;margin-bottom:10px;padding:8px 10px;border-radius:4px;font-size:12.5px;"></div>

			<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
				<?php if ( ! empty( $feeds ) ) : ?>
					<button type="button" class="button" id="f2s-send-entry-btn" data-entry-id="<?php echo esc_attr( $entry_id ); ?>" data-form-id="<?php echo esc_attr( $form_id ); ?>">
						<?php esc_html_e( 'Send to Google Sheets', 'form2sheet' ); ?>
					</button>
				<?php endif; ?>
				<a href="<?php echo esc_url( $logs_url ); ?>" class="button">
					<?php esc_html_e( 'Go to Logs', 'form2sheet' ); ?>
				</a>
			</div>
		</div>

		<?php if ( ! empty( $feeds ) ) : ?>
			<?php
			$inline_js = sprintf(
				'(function(){var btn=document.getElementById("f2s-send-entry-btn");if(!btn)return;btn.addEventListener("click",function(){var origText=btn.textContent;var feedback=document.getElementById("f2s-entry-feedback");btn.disabled=true;btn.textContent=%1$s;feedback.style.display="none";var body=new URLSearchParams();body.append("action","f2s_sync_single_entry");body.append("nonce",%2$s);body.append("source_plugin","gravityforms");body.append("entry_id",btn.getAttribute("data-entry-id"));body.append("form_id",btn.getAttribute("data-form-id"));fetch(%3$s,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8"},body:body.toString()}).then(function(r){return r.json();}).then(function(res){if(res&&res.success){if(res.data&&res.data.html){document.getElementById("f2s-entry-status-list").innerHTML=res.data.html;}feedback.style.display="block";feedback.style.background="#ecfdf5";feedback.style.color="#065f46";feedback.style.border="1px solid #a7f3d0";feedback.textContent=res.data.message;}else{throw new Error((res&&res.data&&res.data.message)?res.data.message:"Sync failed.");}}).catch(function(err){feedback.style.display="block";feedback.style.background="#fef2f2";feedback.style.color="#991b1b";feedback.style.border="1px solid #fecaca";feedback.textContent=err.message;}).finally(function(){btn.disabled=false;btn.textContent=origText;});});})();',
				wp_json_encode( __( 'Sending…', 'form2sheet' ) ),
				wp_json_encode( $nonce ),
				wp_json_encode( admin_url( 'admin-ajax.php' ) )
			);
			wp_register_script( 'f2s-gf-entry-meta', '', array(), F2S_VERSION, true );
			wp_enqueue_script( 'f2s-gf-entry-meta' );
			wp_add_inline_script( 'f2s-gf-entry-meta', $inline_js );
			?>
		<?php endif; ?>
		<?php
	}

	/**
	 * Feed list page.
	 *
	 * @param mixed $form Form definition.
	 * @return mixed Result of feed list page.
	 */
	public function feed_list_page( $form = null ) {
		$form_id    = is_array( $form ) && isset( $form['id'] ) ? absint( $form['id'] ) : absint( rgget( 'id' ) );
		$wizard_url = admin_url( 'admin.php?page=form2sheet&tab=wizard&source=gravityforms&form_id=' . $form_id );
		$feeds_url  = admin_url( 'admin.php?page=form2sheet&tab=integrations&source=gravityforms&form_id=' . $form_id );
		?>
		<div class="f2s-gf-bridge" style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;max-width:760px;">
			<h3 style="margin-top:0;font-size:18px;color:#0f172a;">
				<?php esc_html_e( 'Form2Sheet — Google Sheets Integration', 'form2sheet' ); ?>
			</h3>
			<p style="color:#475569;font-size:14px;line-height:1.6;">
				<?php esc_html_e( 'Manage Google Sheets connections, smart column auto-mapping, conditional logic, and real-time sync logs for this form in Form2Sheet.', 'form2sheet' ); ?>
			</p>
			<p style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:0;">
				<a href="<?php echo esc_url( $wizard_url ); ?>" style="display:inline-flex;align-items:center;justify-content:center;padding:10px 18px;background:#059669;border:1px solid #059669;border-radius:6px;color:#ffffff;font-size:13.5px;font-weight:600;text-decoration:none;line-height:1.2;">
					<?php esc_html_e( 'Open Integration Wizard for This Form', 'form2sheet' ); ?>
				</a>
				<a href="<?php echo esc_url( $feeds_url ); ?>" style="display:inline-flex;align-items:center;justify-content:center;padding:10px 18px;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;color:#0f172a;font-size:13.5px;font-weight:600;text-decoration:none;line-height:1.2;">
					<?php esc_html_e( 'View Form Connections', 'form2sheet' ); ?>
				</a>
			</p>
		</div>
		<?php
	}

	/**
	 * Plugin settings page.
	 *
	 * @return mixed Result of plugin settings page.
	 */
	public function plugin_settings_page() {
		$settings_url = admin_url( 'admin.php?page=form2sheet&tab=settings' );
		?>
		<div class="f2s-gf-bridge" style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;max-width:760px;">
			<h3 style="margin-top:0;font-size:18px;color:#0f172a;">
				<?php esc_html_e( 'Form2Sheet Settings', 'form2sheet' ); ?>
			</h3>
			<p style="color:#475569;font-size:14px;line-height:1.6;margin-bottom:18px;">
				<?php esc_html_e( 'Configure Google OAuth 2.0 credentials, connected Google accounts, and global sync preferences in the Form2Sheet workspace.', 'form2sheet' ); ?>
			</p>
			<a href="<?php echo esc_url( $settings_url ); ?>" style="display:inline-flex;align-items:center;justify-content:center;padding:10px 18px;background:#059669;border:1px solid #059669;border-radius:6px;color:#ffffff;font-size:13.5px;font-weight:600;text-decoration:none;line-height:1.2;">
				<?php esc_html_e( 'Go to Form2Sheet Settings', 'form2sheet' ); ?>
			</a>
		</div>
		<?php
	}
}
