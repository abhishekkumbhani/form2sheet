<?php
/**
 * Fluent Forms Source Module for Form2Sheet.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Source_Fluent_Forms
 */
class F2S_Source_Fluent_Forms implements F2S_Source_Interface {

	/**
	 * Field elements that do not store user-submitted data.
	 */
	const NON_DATA_ELEMENTS = array( 'custom_html', 'section_break', 'recaptcha', 'hcaptcha', 'turnstile', 'step_start', 'custom_submit_button', 'action_hook' );

	/**
	 * {@inheritdoc}
	 */
	public function get_slug() {
		return 'fluentform';
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_label() {
		return __( 'Fluent Forms', 'form2sheet' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_description() {
		return __( 'Real-time submission sync, compound fields, file uploads, conditional logic, and batch backfill.', 'form2sheet' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function is_plugin_active() {
		return defined( 'FLUENTFORM' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function init() {
		add_action( 'fluentform/submission_inserted', array( $this, 'on_submission' ), 20, 3 );
		if ( is_admin() && F2S_Module_Manager::show_forms_list_column() ) {
			add_action( 'admin_footer', array( $this, 'inject_forms_list_badge_script' ) );
		}
	}

	/**
	 * Inject a lightweight "Google Sheets" status column into the Fluent Forms All Forms table.
	 */
	public function inject_forms_list_badge_script() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$form_id = isset( $_GET['form_id'] ) ? absint( $_GET['form_id'] ) : 0;

		if ( 'fluent_forms' !== $page || $form_id > 0 ) {
			return;
		}

		$payload       = F2S_Module_Manager::get_forms_list_badge_payload( 'fluentform', $this->get_forms() );
		$badges_map    = $payload['badges'];
		$default_badge = $payload['default_badge'];
		$col_title     = $payload['column_title'];
		?>
		<script>
		(function() {
			var badges = <?php echo wp_json_encode( $badges_map ); ?>;
			var colTitle = <?php echo wp_json_encode( $col_title ); ?>;
			var defaultBadge = <?php echo wp_json_encode( $default_badge ); ?>;
			var scheduled = false;

			function extractFormId(tr) {
				var link = tr.querySelector('a[href*="form_id="]');
				if (link) {
					var m = link.getAttribute('href').match(/form_id=(\d+)/);
					if (m) {
						var parsed = parseInt(m[1], 10);
						if (parsed > 0) return parsed;
					}
				}
				var cells = tr.querySelectorAll('td');
				for (var i = 0; i < Math.min(cells.length, 3); i++) {
					var txt = (cells[i].textContent || '').trim();
					var idMatch = txt.match(/^#?(\d+)$/);
					if (idMatch) {
						var num = parseInt(idMatch[1], 10);
						if (num > 0) return num;
					}
				}
				return 0;
			}

			function findTargetColumnIndex(headerRow) {
				var ths = Array.prototype.slice.call(headerRow.children);
				for (var i = 0; i < ths.length; i++) {
					var text = (ths[i].textContent || '').trim().toLowerCase();
					if (text === 'active' || text === 'status') {
						return i + 1;
					}
				}
				// Fallback: insert right before the trailing empty actions column if present.
				if (ths.length > 1 && (ths[ths.length - 1].textContent || '').trim() === '') {
					return ths.length - 1;
				}
				return ths.length;
			}

			function injectColumns() {
				scheduled = false;
				var modernWrap = document.getElementById('fluentform_modern_mount') || document.querySelector('.ff_form_wrap');
				var legacyWrap = document.getElementById('ff_all_forms_app') || document.querySelector('.ff_all_forms_wrap');
				var wrap = modernWrap || legacyWrap;
				if (!wrap) return;

				var headerRow = wrap.querySelector('.el-table__header thead tr') || wrap.querySelector('table thead tr');
				if (!headerRow) return;

				var insertIdx = findTargetColumnIndex(headerRow);
				if (!headerRow.querySelector('.f2s-ff-th')) {
					var th = document.createElement('th');
					var refTh = headerRow.children[insertIdx] || null;
					var prevTh = refTh ? refTh.previousElementSibling : headerRow.lastElementChild;
					var isElTable = !!wrap.querySelector('.el-table__header');
					if (isElTable) {
						th.className = 'el-table__cell is-leaf f2s-ff-th';
						var thCell = document.createElement('div');
						thCell.className = 'cell';
						thCell.textContent = colTitle;
						th.appendChild(thCell);
					} else {
						var copiedThClass = (prevTh && prevTh.className) ? prevTh.className.replace(/\bf2s-ff-th\b/g, '').trim() : '';
						th.className = (copiedThClass ? copiedThClass + ' ' : '') + 'f2s-ff-th';
						th.style.whiteSpace = 'nowrap';
						th.style.minWidth = '140px';
						th.style.width = '140px';
						th.style.maxWidth = '140px';
						th.style.paddingLeft = '8px';
						th.style.paddingRight = '12px';
						th.style.boxSizing = 'border-box';
						th.textContent = colTitle;
					}
					if (refTh) {
						headerRow.insertBefore(th, refTh);
					} else {
						headerRow.appendChild(th);
					}
					// Keep Element UI or FfDataTable colgroup aligned if present.
					var tableEl = headerRow.closest('table');
					var modernColgroup = !isElTable && tableEl ? tableEl.querySelector('colgroup') : null;
					if (modernColgroup && !modernColgroup.querySelector('.f2s-ff-col')) {
						var mCol = document.createElement('col');
						mCol.className = 'f2s-ff-col';
						mCol.style.width = '140px';
						mCol.style.minWidth = '140px';
						mCol.style.maxWidth = '140px';
						var mRefCol = modernColgroup.children[insertIdx] || null;
						if (mRefCol) modernColgroup.insertBefore(mCol, mRefCol);
						else modernColgroup.appendChild(mCol);
					}
					var headerColgroup = wrap.querySelector('.el-table__header colgroup');
					if (headerColgroup && !headerColgroup.querySelector('.f2s-ff-col')) {
						var col = document.createElement('col');
						col.className = 'f2s-ff-col';
						col.setAttribute('width', '140');
						var refCol = headerColgroup.children[insertIdx] || null;
						if (refCol) headerColgroup.insertBefore(col, refCol);
						else headerColgroup.appendChild(col);
					}
				}

				var bodyColgroup = wrap.querySelector('.el-table__body colgroup');
				if (bodyColgroup && !bodyColgroup.querySelector('.f2s-ff-col')) {
					var bCol = document.createElement('col');
					bCol.className = 'f2s-ff-col';
					bCol.setAttribute('width', '140');
					var bRefCol = bodyColgroup.children[insertIdx] || null;
					if (bRefCol) bodyColgroup.insertBefore(bCol, bRefCol);
					else bodyColgroup.appendChild(bCol);
				}

				var rows = wrap.querySelectorAll('.el-table__body tbody tr');
				if (!rows.length) {
					rows = wrap.querySelectorAll('table tbody tr');
				}
				rows.forEach(function(tr) {
					if (tr.querySelector('.f2s-ff-td')) return;
					if (tr.children.length < 2) return; // Skip empty-state colspan rows.

					var fid = extractFormId(tr);
					var td = document.createElement('td');
					var refTd = tr.children[insertIdx] || null;
					var prevTd = refTd ? refTd.previousElementSibling : tr.lastElementChild;
					var isElRow = !!tr.closest('.el-table__body');
					var html = (fid && badges[fid]) ? badges[fid] : defaultBadge;
					if (isElRow) {
						td.className = 'el-table__cell f2s-ff-td';
						td.innerHTML = '<div class="cell">' + html + '</div>';
					} else {
						var copiedTdClass = (prevTd && prevTd.className) ? prevTd.className.replace(/\bf2s-ff-td\b/g, '').trim() : '';
						td.className = (copiedTdClass ? copiedTdClass + ' ' : '') + 'f2s-ff-td';
						td.style.whiteSpace = 'nowrap';
						td.style.verticalAlign = 'middle';
						td.style.minWidth = '140px';
						td.style.width = '140px';
						td.style.maxWidth = '140px';
						td.style.paddingLeft = '8px';
						td.style.paddingRight = '12px';
						td.style.boxSizing = 'border-box';
						td.innerHTML = html;
					}
					if (refTd) {
						tr.insertBefore(td, refTd);
					} else {
						tr.appendChild(td);
					}
				});
			}

			function scheduleInject() {
				if (scheduled) return;
				scheduled = true;
				window.requestAnimationFrame(injectColumns);
			}

			var observer = new MutationObserver(scheduleInject);
			observer.observe(document.body, { childList: true, subtree: true });
			injectColumns();
		})();
		</script>
		<?php
	}

	/**
	 * Handle Fluent Forms submission hook.
	 *
	 * @param int    $insert_id Submission ID.
	 * @param array  $form_data Submitted form data.
	 * @param object $form      Fluent Forms form object.
	 */
	public function on_submission( $insert_id, $form_data, $form ) {
		if ( empty( $insert_id ) || empty( $form->id ) ) {
			return;
		}

		$entry = $this->get_entry( $insert_id );
		if ( ! $entry ) {
			$entry = array(
				'id'           => absint( $insert_id ),
				'form_id'      => absint( $form->id ),
				'date_created' => current_time( 'mysql', true ),
				'source_url'   => '',
				'ip'           => '',
				'user_id'      => get_current_user_id(),
				'data'         => is_array( $form_data ) ? $form_data : array(),
			);
		}

		F2S_Sync_Engine::instance()->handle_submission( 'fluentform', $entry, $form );
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_forms() {
		global $wpdb;
		$forms_table = $wpdb->prefix . 'fluentform_forms';
		$subs_table  = $wpdb->prefix . 'fluentform_submissions';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$forms = $wpdb->get_results( $wpdb->prepare( 'SELECT id, title, form_fields FROM %i ORDER BY title ASC', $forms_table ) );
		if ( empty( $forms ) ) {
			return array();
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$count_rows = $wpdb->get_results( $wpdb->prepare( "SELECT form_id, COUNT(*) as cnt FROM %i WHERE status != 'trashed' GROUP BY form_id", $subs_table ), ARRAY_A );
		$counts     = array();
		foreach ( (array) $count_rows as $r ) {
			$counts[ (int) $r['form_id'] ] = (int) $r['cnt'];
		}

		$out = array();
		foreach ( $forms as $form ) {
			$fid    = (int) $form->id;
			$fields = $this->extract_raw_inputs( $form );
			$out[]  = array(
				'id'          => $fid,
				'title'       => (string) $form->title,
				'entry_count' => isset( $counts[ $fid ] ) ? $counts[ $fid ] : 0,
				'field_count' => count( $fields ),
				'source'      => 'fluentform',
			);
		}

		return $out;
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_form_meta_map() {
		$map = array();
		foreach ( $this->get_forms() as $f ) {
			$map[ (int) $f['id'] ] = array(
				'title'   => $f['title'],
				'entries' => $f['entry_count'],
			);
		}
		return $map;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 */
	public function get_form( $form_id ) {
		global $wpdb;
		$forms_table = $wpdb->prefix . 'fluentform_forms';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$form = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM %i WHERE id = %d LIMIT 1', $forms_table, absint( $form_id ) ) );
		return $form ? $form : null;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 */
	public function get_form_fields( $form_id ) {
		$form = $this->get_form( $form_id );
		if ( ! $form ) {
			return array();
		}

		$raw_inputs = $this->extract_raw_inputs( $form );
		$fields     = array();

		foreach ( $raw_inputs as $name => $input ) {
			$element = isset( $input['element'] ) ? (string) $input['element'] : 'text';
			if ( in_array( $element, self::NON_DATA_ELEMENTS, true ) ) {
				continue;
			}

			$label = ! empty( $input['admin_label'] )
				? (string) $input['admin_label']
				: ( ! empty( $input['raw']['settings']['label'] ) ? wp_strip_all_tags( (string) $input['raw']['settings']['label'] ) : $name );

			$type = ( 'input_date' === $element ) ? 'date' : $element;

			$fields[] = array(
				'key'   => (string) $name,
				'label' => $label,
				'type'  => $type,
				'group' => 'form',
			);

			// Expose sub-fields for compound inputs (Name, Address).
			if ( ! empty( $input['raw']['fields'] ) && is_array( $input['raw']['fields'] ) ) {
				foreach ( $input['raw']['fields'] as $sub_key => $sub_field ) {
					if ( isset( $sub_field['settings']['visible'] ) && false === $sub_field['settings']['visible'] ) {
						continue;
					}
					$sub_label = ! empty( $sub_field['settings']['label'] ) ? wp_strip_all_tags( (string) $sub_field['settings']['label'] ) : $sub_key;
					$fields[]  = array(
						'key'   => $name . '.' . $sub_key,
						'label' => $label . ' — ' . $sub_label,
						'type'  => $type . '_sub',
						'group' => 'form_sub',
					);
				}
			}
		}

		$meta_fields = array(
			array(
				'key'   => 'entry_id',
				'label' => __( 'Entry ID', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'date_created',
				'label' => __( 'Submission Date', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'form_title',
				'label' => __( 'Form Title', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'source_url',
				'label' => __( 'Source URL', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'ip',
				'label' => __( 'User IP Address', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'created_by',
				'label' => __( 'Submitted By (User)', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'custom_value',
				'label' => __( 'Custom / Merge Tag Value…', 'form2sheet' ),
				'type'  => 'custom',
				'group' => 'custom',
			),
		);

		return array_merge( $fields, $meta_fields );
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 */
	public function count_entries( $form_id ) {
		global $wpdb;
		$subs_table = $wpdb->prefix . 'fluentform_submissions';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM %i WHERE form_id = %d AND status != 'trashed'", $subs_table, absint( $form_id ) ) );
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 * @param mixed $offset Entry offset.
	 * @param mixed $limit Maximum number of entries.
	 */
	public function get_entries( $form_id, $offset = 0, $limit = 20 ) {
		global $wpdb;
		$subs_table = $wpdb->prefix . 'fluentform_submissions';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT * FROM %i WHERE form_id = %d AND status != 'trashed' ORDER BY id ASC LIMIT %d OFFSET %d",
				$subs_table,
				absint( $form_id ),
				absint( $limit ),
				absint( $offset )
			),
			ARRAY_A
		);

		$entries = array();
		foreach ( (array) $rows as $row ) {
			$entries[] = $this->normalize_submission_row( $row );
		}
		return $entries;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $entry_id Entry ID.
	 */
	public function get_entry( $entry_id ) {
		global $wpdb;
		$subs_table = $wpdb->prefix . 'fluentform_submissions';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM %i WHERE id = %d LIMIT 1', $subs_table, absint( $entry_id ) ), ARRAY_A );
		return $row ? $this->normalize_submission_row( $row ) : null;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $key Key.
	 * @param mixed $form Form definition.
	 * @param mixed $entry Form submission entry.
	 * @param mixed $date_format PHP date format.
	 */
	public function extract_entry_value( $key, $form, $entry, $date_format = 'd/m/Y h:i:s A' ) {
		switch ( $key ) {
			case 'entry_id':
				return isset( $entry['id'] ) ? (string) $entry['id'] : '';
			case 'date_created':
				if ( empty( $entry['date_created'] ) ) {
					return '';
				}
				$ts = strtotime( $entry['date_created'] . ' UTC' );
				return $ts ? wp_date( $date_format, $ts ) : (string) $entry['date_created'];
			case 'form_title':
				return is_object( $form ) && isset( $form->title ) ? (string) $form->title : '';
			case 'source_url':
				return isset( $entry['source_url'] ) ? (string) $entry['source_url'] : '';
			case 'ip':
				return isset( $entry['ip'] ) ? (string) $entry['ip'] : '';
			case 'created_by':
				if ( empty( $entry['user_id'] ) ) {
					return __( 'Guest', 'form2sheet' );
				}
				$user = get_userdata( absint( $entry['user_id'] ) );
				return $user ? $user->user_login . ' (' . $user->user_email . ')' : (string) $entry['user_id'];
		}

		$data = isset( $entry['data'] ) && is_array( $entry['data'] ) ? $entry['data'] : array();

		// Compound sub-key e.g. names.first_name or address_1.city.
		if ( false !== strpos( (string) $key, '.' ) ) {
			list( $parent, $sub ) = explode( '.', (string) $key, 2 );
			if ( isset( $data[ $parent ] ) && is_array( $data[ $parent ] ) && isset( $data[ $parent ][ $sub ] ) ) {
				return $this->flatten_value( $data[ $parent ][ $sub ] );
			}
			return '';
		}

		if ( ! isset( $data[ $key ] ) ) {
			return '';
		}

		$raw = $data[ $key ];

		// Check if this field is a date input.
		$inputs = $this->extract_raw_inputs( $form );
		if ( isset( $inputs[ $key ]['element'] ) && 'input_date' === $inputs[ $key ]['element'] && is_string( $raw ) && '' !== $raw ) {
			$date_only_fmt = F2S_Field_Mapper::get_date_only_format( $date_format );
			try {
				$dt = new DateTimeImmutable( $raw, new DateTimeZone( 'UTC' ) );
				return $dt->format( $date_only_fmt );
			} catch ( Exception $e ) {
				return $raw;
			}
		}

		if ( isset( $inputs[ $key ]['element'] ) && in_array( $inputs[ $key ]['element'], array( 'terms_and_condition', 'gdpr_agreement' ), true ) ) {
			return ! empty( $raw ) ? __( 'Yes', 'form2sheet' ) : __( 'No', 'form2sheet' );
		}

		return $this->flatten_value( $raw );
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $template Merge tag template.
	 * @param mixed $form Form definition.
	 * @param mixed $entry Form submission entry.
	 * @param mixed $date_format PHP date format.
	 */
	public function resolve_custom_value( $template, $form, $entry, $date_format = 'd/m/Y h:i:s A' ) {
		if ( '' === $template ) {
			return '';
		}

		$data     = isset( $entry['data'] ) && is_array( $entry['data'] ) ? $entry['data'] : array();
		$date_str = '';
		if ( ! empty( $entry['date_created'] ) ) {
			$ts       = strtotime( $entry['date_created'] . ' UTC' );
			$date_str = $ts ? wp_date( $date_format, $ts ) : (string) $entry['date_created'];
		}

		$resolved = str_replace(
			array( '{entry_id}', '{submission.id}', '{form_id}', '{form_title}', '{form.title}', '{date_created}', '{source_url}', '{ip}' ),
			array(
				isset( $entry['id'] ) ? (string) $entry['id'] : '',
				isset( $entry['id'] ) ? (string) $entry['id'] : '',
				isset( $entry['form_id'] ) ? (string) $entry['form_id'] : '',
				is_object( $form ) && isset( $form->title ) ? (string) $form->title : '',
				is_object( $form ) && isset( $form->title ) ? (string) $form->title : '',
				$date_str,
				isset( $entry['source_url'] ) ? (string) $entry['source_url'] : '',
				isset( $entry['ip'] ) ? (string) $entry['ip'] : '',
			),
			$template
		);

		// Replace {inputs.field_name} or {field_name} tokens.
		return preg_replace_callback(
			'/\{(?:inputs\.)?([a-zA-Z0-9_.-]+)\}/',
			function ( $matches ) use ( $data, $form, $entry, $date_format ) {
				$k = $matches[1];
				if ( isset( $data[ $k ] ) || false !== strpos( $k, '.' ) ) {
					return $this->extract_entry_value( $k, $form, $entry, $date_format );
				}
				return $matches[0];
			},
			$resolved
		);
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $feed Integration feed.
	 * @param mixed $form Form definition.
	 * @param mixed $entry Form submission entry.
	 */
	public function evaluate_conditional_logic( $feed, $form, $entry ) {
		if ( empty( $feed['conditional_logic'] ) ) {
			return true;
		}
		$logic = is_array( $feed['conditional_logic'] ) ? $feed['conditional_logic'] : json_decode( (string) $feed['conditional_logic'], true );
		if ( empty( $logic['enabled'] ) || empty( $logic['rules'] ) ) {
			return true;
		}

		$logic_type = ! empty( $logic['logic_type'] ) && 'any' === $logic['logic_type'] ? 'any' : 'all';
		$results    = array();

		foreach ( $logic['rules'] as $rule ) {
			if ( empty( $rule['field_id'] ) ) {
				continue;
			}
			$op        = ! empty( $rule['operator'] ) ? $rule['operator'] : 'is';
			$target    = isset( $rule['value'] ) ? (string) $rule['value'] : '';
			$actual    = $this->extract_entry_value( (string) $rule['field_id'], $form, $entry );
			$results[] = $this->compare_values( $actual, $op, $target );
		}

		if ( empty( $results ) ) {
			return true;
		}

		return 'any' === $logic_type ? in_array( true, $results, true ) : ! in_array( false, $results, true );
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $entry_id Entry ID.
	 * @param mixed $note Entry note.
	 */
	public function add_entry_note( $entry_id, $note ) {
		// Fluent Forms Pro handles submission logs internally; no-op in free core.
	}

	/**
	 * Extract normalized inputs from a Fluent Forms form object.
	 *
	 * @param object $form Fluent Forms form row.
	 * @return array
	 */
	/**
	 * Per-request cache of parsed Fluent Forms input schemas keyed by form ID.
	 *
	 * @var array
	 */
	private $inputs_cache = array();

	/**
	 * Extract raw inputs.
	 *
	 * @param mixed $form Form definition.
	 * @return mixed Result of extract raw inputs.
	 */
	private function extract_raw_inputs( $form ) {
		$fid = is_object( $form ) && isset( $form->id ) ? (int) $form->id : 0;
		if ( $fid && isset( $this->inputs_cache[ $fid ] ) ) {
			return $this->inputs_cache[ $fid ];
		}

		$parsed = array();
		if ( class_exists( '\FluentForm\App\Modules\Form\FormFieldsParser' ) ) {
			$inputs = \FluentForm\App\Modules\Form\FormFieldsParser::getEntryInputs( $form, array( 'admin_label', 'raw' ) );
			if ( is_array( $inputs ) ) {
				$parsed = $inputs;
			}
		}

		if ( empty( $parsed ) ) {
			$decoded = isset( $form->form_fields ) ? json_decode( (string) $form->form_fields, true ) : array();
			if ( ! empty( $decoded['fields'] ) && is_array( $decoded['fields'] ) ) {
				$this->collect_fields_recursive( $decoded['fields'], $parsed );
			}
		}

		if ( $fid ) {
			$this->inputs_cache[ $fid ] = $parsed;
		}
		return $parsed;
	}

	/**
	 * Recursively collect fields from Fluent Forms container columns.
	 *
	 * @param array $fields Fields array.
	 * @param array $out    Output map by attribute name.
	 */
	private function collect_fields_recursive( $fields, &$out ) {
		foreach ( $fields as $field ) {
			if ( ! empty( $field['columns'] ) && is_array( $field['columns'] ) ) {
				foreach ( $field['columns'] as $col ) {
					if ( ! empty( $col['fields'] ) ) {
						$this->collect_fields_recursive( $col['fields'], $out );
					}
				}
				continue;
			}
			$name = isset( $field['attributes']['name'] ) ? (string) $field['attributes']['name'] : '';
			if ( '' !== $name ) {
				$out[ $name ] = array(
					'element'     => isset( $field['element'] ) ? $field['element'] : 'text',
					'admin_label' => isset( $field['settings']['admin_field_label'] ) ? $field['settings']['admin_field_label'] : '',
					'raw'         => $field,
				);
			}
		}
	}

	/**
	 * Normalize a fluentform_submissions DB row.
	 *
	 * @param array $row DB row.
	 * @return array
	 */
	private function normalize_submission_row( $row ) {
		$decoded = isset( $row['response'] ) ? json_decode( (string) $row['response'], true ) : array();
		return array(
			'id'           => isset( $row['id'] ) ? (int) $row['id'] : 0,
			'form_id'      => isset( $row['form_id'] ) ? (int) $row['form_id'] : 0,
			'date_created' => isset( $row['created_at'] ) ? (string) $row['created_at'] : '',
			'source_url'   => isset( $row['source_url'] ) ? (string) $row['source_url'] : '',
			'ip'           => isset( $row['ip'] ) ? (string) $row['ip'] : '',
			'user_id'      => isset( $row['user_id'] ) ? (int) $row['user_id'] : 0,
			'data'         => is_array( $decoded ) ? $decoded : array(),
		);
	}

	/**
	 * Flatten array/scalar Fluent Forms field values cleanly for spreadsheet cells.
	 *
	 * @param mixed $val Field value.
	 * @return string
	 */
	private function flatten_value( $val ) {
		if ( is_array( $val ) ) {
			$parts = array();
			foreach ( $val as $item ) {
				$s = trim( $this->flatten_value( $item ) );
				if ( '' !== $s ) {
					$parts[] = $s;
				}
			}
			return implode( ', ', $parts );
		}
		return (string) $val;
	}

	/**
	 * Compare an actual entry value against a conditional logic rule.
	 *
	 * @param string $actual   Entry value.
	 * @param string $operator Comparison operator.
	 * @param string $target   Rule target value.
	 * @return bool
	 */
	private function compare_values( $actual, $operator, $target ) {
		$a = mb_strtolower( trim( (string) $actual ) );
		$t = mb_strtolower( trim( (string) $target ) );

		switch ( $operator ) {
			case 'isnot':
				return $a !== $t;
			case 'contains':
				return '' !== $t && false !== mb_strpos( $a, $t );
			case 'starts_with':
				return '' !== $t && 0 === mb_strpos( $a, $t );
			case 'ends_with':
				return '' !== $t && mb_substr( $a, -mb_strlen( $t ) ) === $t;
			case 'greater_than':
				return is_numeric( $actual ) && is_numeric( $target ) && (float) $actual > (float) $target;
			case 'less_than':
				return is_numeric( $actual ) && is_numeric( $target ) && (float) $actual < (float) $target;
			case 'is_empty':
				return '' === $a;
			case 'is_not_empty':
				return '' !== $a;
			case 'is':
			default:
				return $a === $t;
		}
	}
}
