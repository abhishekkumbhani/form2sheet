<?php
/**
 * Contact Form 7 Source Module for Form2Sheet.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Source_CF7
 */
class F2S_Source_CF7 implements F2S_Source_Interface {

	/**
	 * CF7 form-tag base types that do not store user-submitted values.
	 */
	const NON_DATA_BASETYPES = array( 'submit', 'recaptcha', 'turnstile', 'hcaptcha', 'response', 'count', 'placeholder' );

	/**
	 * {@inheritdoc}
	 */
	public function get_slug() {
		return 'cf7';
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_label() {
		return __( 'Contact Form 7', 'form2sheet' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_description() {
		return __( 'Real-time shortcode field sync, pipes & special mail tags, file uploads, conditional logic, and Forms list badge.', 'form2sheet' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function is_plugin_active() {
		return defined( 'WPCF7_VERSION' ) && class_exists( 'WPCF7_ContactForm' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function init() {
		add_action( 'wpcf7_before_send_mail', array( $this, 'on_submission' ), 20, 3 );

		if ( is_admin() && F2S_Module_Manager::show_forms_list_column() ) {
			add_action( 'current_screen', array( $this, 'register_dynamic_list_column' ) );
			add_filter( 'manage_contact_page_wpcf7_columns', array( $this, 'add_form_list_column' ), 20 );
			add_filter( 'manage_toplevel_page_wpcf7_columns', array( $this, 'add_form_list_column' ), 20 );
			add_filter( 'manage_toplevel_page_wpcf7-dashboard_columns', array( $this, 'add_form_list_column' ), 20 );
			add_action( 'wpcf7_manage_custom_column', array( $this, 'render_form_list_column' ), 10, 2 );
			add_action( 'admin_head', array( $this, 'print_form_list_column_styles' ) );
		}
	}

	/**
	 * Dynamically register the column filter on the active CF7 screen ID
	 * (handles both English `contact_page_wpcf7` and localized parent slugs).
	 *
	 * @param WP_Screen $screen Current admin screen object.
	 */
	public function register_dynamic_list_column( $screen ) {
		if ( ! $screen instanceof WP_Screen || empty( $screen->id ) ) {
			return;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$post = isset( $_GET['post'] ) ? absint( wp_unslash( $_GET['post'] ) ) : 0;

		if ( ( 'wpcf7' === $page && 0 === $post ) || 'wpcf7-dashboard' === $page ) {
			add_filter( 'manage_' . $screen->id . '_columns', array( $this, 'add_form_list_column' ), 20 );
		}
	}

	/**
	 * Add "Sheet Integration" column to the Contact Form 7 Forms list table.
	 *
	 * @param array $columns Existing table columns.
	 * @return array
	 */
	public function add_form_list_column( $columns ) {
		if ( isset( $columns['f2s_sheets'] ) ) {
			return $columns;
		}

		$new_columns = array();
		$inserted    = false;
		foreach ( (array) $columns as $key => $label ) {
			if ( 'date' === $key && ! $inserted ) {
				$new_columns['f2s_sheets'] = esc_html__( 'Sheet Integration', 'form2sheet' );
				$inserted                  = true;
			}
			$new_columns[ $key ] = $label;
		}
		if ( ! $inserted ) {
			$new_columns['f2s_sheets'] = esc_html__( 'Sheet Integration', 'form2sheet' );
		}
		return $new_columns;
	}

	/**
	 * Render "Connected" / "Not Connected" badge inside CF7 Forms list table.
	 *
	 * @param string $column_name Current column key.
	 * @param int    $form_id     Contact Form 7 post ID.
	 */
	public function render_form_list_column( $column_name, $form_id ) {
		if ( 'f2s_sheets' !== $column_name ) {
			return;
		}
		$counts  = F2S_Module_Manager::get_form_feed_counts( 'cf7' );
		$form_id = absint( $form_id );
		$count   = isset( $counts[ $form_id ] ) ? $counts[ $form_id ] : 0;

		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Escaped inside render_status_badge_html().
		echo F2S_Module_Manager::render_status_badge_html( 'cf7', $form_id, $count );
	}

	/**
	 * Enforce 140px max width on the CF7 Forms list Sheet Integration column.
	 */
	public function print_form_list_column_styles() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';
		if ( 'wpcf7' !== $page && 'wpcf7-dashboard' !== $page ) {
			return;
		}
		echo '<style>.wp-list-table th.column-f2s_sheets,.wp-list-table td.column-f2s_sheets{width:140px;min-width:128px;max-width:140px;white-space:nowrap;box-sizing:border-box;}.wp-list-table td.column-f2s_sheets{vertical-align:top;}</style>';
	}

	/**
	 * Handle Contact Form 7 form submission before mail dispatch.
	 *
	 * @param WPCF7_ContactForm     $contact_form CF7 form instance.
	 * @param bool                  $abort        Whether mail sending is aborted.
	 * @param WPCF7_Submission|null $submission   Submission instance.
	 */
	public function on_submission( $contact_form, &$abort, $submission = null ) {
		static $processed = array();

		if ( ! empty( $abort ) || ! $contact_form instanceof WPCF7_ContactForm ) {
			return;
		}

		if ( ! $submission && class_exists( 'WPCF7_Submission' ) ) {
			$submission = WPCF7_Submission::get_instance();
		}

		if ( ! $submission ) {
			return;
		}

		$obj_id = function_exists( 'spl_object_id' ) ? spl_object_id( $submission ) : md5( serialize( $submission->get_posted_data() ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_serialize
		if ( isset( $processed[ $obj_id ] ) ) {
			return;
		}
		$processed[ $obj_id ] = true;

		$form_id = absint( $contact_form->id() );
		if ( ! $form_id ) {
			return;
		}

		$posted   = $submission->get_posted_data();
		$data     = is_array( $posted ) ? $posted : array();
		$uploaded = method_exists( $submission, 'uploaded_files' ) ? (array) $submission->uploaded_files() : array();

		foreach ( $uploaded as $field_name => $paths ) {
			$names               = array_map( 'basename', (array) $paths );
			$data[ $field_name ] = implode( ', ', array_filter( $names ) );
		}

		// Resolve CF7 piped values (e.g. [select dept "Sales|sales@example.com"]) alongside raw values.
		if ( method_exists( $contact_form, 'scan_form_tags' ) ) {
			foreach ( (array) $contact_form->scan_form_tags() as $tag ) {
				if ( empty( $tag->name ) || empty( $tag->pipes ) || ! $tag->pipes instanceof WPCF7_Pipes || $tag->pipes->zero() ) {
					continue;
				}
				if ( isset( $data[ $tag->name ] ) ) {
					$raw_val = $data[ $tag->name ];
					if ( is_array( $raw_val ) ) {
						$piped = array();
						foreach ( $raw_val as $item ) {
							$piped[] = $tag->pipes->do_pipe( (string) $item );
						}
						$data[ $tag->name . '__pipe' ] = $piped;
					} else {
						$data[ $tag->name . '__pipe' ] = $tag->pipes->do_pipe( (string) $raw_val );
					}
				}
			}
		}

		$post_id    = method_exists( $submission, 'get_meta' ) ? absint( $submission->get_meta( 'container_post_id' ) ) : 0;
		$source_url = method_exists( $submission, 'get_meta' ) ? (string) $submission->get_meta( 'url' ) : '';
		$remote_ip  = method_exists( $submission, 'get_meta' ) ? (string) $submission->get_meta( 'remote_ip' ) : '';
		$user_agent = method_exists( $submission, 'get_meta' ) ? (string) $submission->get_meta( 'user_agent' ) : '';
		$user_id    = method_exists( $submission, 'get_meta' ) ? absint( $submission->get_meta( 'current_user_id' ) ) : get_current_user_id();
		$user_obj   = $user_id ? get_userdata( $user_id ) : false;

		$seq = absint( get_option( 'f2s_cf7_entry_seq', 0 ) ) + 1;
		update_option( 'f2s_cf7_entry_seq', $seq, false );

		$entry = array(
			'id'           => $seq,
			'form_id'      => $form_id,
			'date_created' => current_time( 'mysql', true ),
			'source_url'   => $source_url,
			'ip'           => $remote_ip,
			'user_id'      => $user_id,
			'data'         => $data,
			'meta'         => array(
				'_remote_ip'  => $remote_ip,
				'_user_agent' => $user_agent,
				'_url'        => $source_url,
				'_post_id'    => $post_id ? (string) $post_id : '',
				'_post_title' => $post_id ? get_the_title( $post_id ) : '',
				'_post_url'   => $post_id ? get_permalink( $post_id ) : '',
				'_site_title' => get_bloginfo( 'name' ),
				'_site_url'   => home_url(),
				'_user_login' => $user_obj ? $user_obj->user_login : '',
				'_user_email' => $user_obj ? $user_obj->user_email : '',
			),
		);

		$normalized_form = $this->normalize_form( $contact_form );
		F2S_Sync_Engine::instance()->handle_submission( 'cf7', $entry, $normalized_form );
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_forms() {
		if ( ! class_exists( 'WPCF7_ContactForm' ) ) {
			return array();
		}

		$cf7_forms = WPCF7_ContactForm::find(
			array(
				'posts_per_page' => -1,
				'orderby'        => 'title',
				'order'          => 'ASC',
			)
		);

		if ( empty( $cf7_forms ) ) {
			return array();
		}

		global $wpdb;
		$logs_table = $wpdb->prefix . 'f2s_logs';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$count_rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT form_id, COUNT(*) as cnt FROM %i WHERE source_plugin = 'cf7' AND status = 'synced' GROUP BY form_id",
				$logs_table
			),
			ARRAY_A
		);
		$counts     = array();
		foreach ( (array) $count_rows as $r ) {
			$counts[ (int) $r['form_id'] ] = (int) $r['cnt'];
		}

		$out = array();
		foreach ( $cf7_forms as $cf7 ) {
			if ( ! $cf7 instanceof WPCF7_ContactForm ) {
				continue;
			}
			$fid    = absint( $cf7->id() );
			$fields = $this->scan_data_tags( $cf7 );
			$out[]  = array(
				'id'          => $fid,
				'title'       => (string) $cf7->title(),
				'entry_count' => isset( $counts[ $fid ] ) ? $counts[ $fid ] : 0,
				'field_count' => count( $fields ),
				'source'      => 'cf7',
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
		if ( ! class_exists( 'WPCF7_ContactForm' ) ) {
			return null;
		}
		$cf7 = WPCF7_ContactForm::get_instance( absint( $form_id ) );
		if ( ! $cf7 instanceof WPCF7_ContactForm ) {
			return null;
		}
		return $this->normalize_form( $cf7 );
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 */
	public function get_form_fields( $form_id ) {
		$form_obj = ( is_object( $form_id ) && ! empty( $form_id->cf7_form ) ) ? $form_id : $this->get_form( $form_id );
		if ( ! $form_obj || empty( $form_obj->cf7_form ) ) {
			return array();
		}

		$cf7      = $form_obj->cf7_form;
		$template = method_exists( $cf7, 'prop' ) ? (string) $cf7->prop( 'form' ) : '';
		$tags     = $this->scan_data_tags( $cf7 );
		$fields   = array();
		$seen     = array();

		foreach ( $tags as $tag ) {
			$name = (string) $tag->name;
			if ( isset( $seen[ $name ] ) ) {
				continue;
			}
			$seen[ $name ] = true;

			$label = $this->infer_tag_label( $name, $template );
			$type  = ! empty( $tag->basetype ) ? (string) $tag->basetype : 'text';

			$fields[] = array(
				'key'    => $name,
				/* translators: 1: Human-readable field label, 2: CF7 shortcode tag name */
				'label'  => sprintf( '%1$s [%2$s]', $label, $name ),
				'header' => $name,
				'type'   => ( 'date' === $type ) ? 'date' : $type,
				'group'  => 'form',
			);

			if ( ! empty( $tag->pipes ) && $tag->pipes instanceof WPCF7_Pipes && ! $tag->pipes->zero() ) {
				$fields[] = array(
					'key'    => $name . '__pipe',
					/* translators: 1: Field label, 2: CF7 tag name */
					'label'  => sprintf( __( '%1$s (Piped Value) [%2$s]', 'form2sheet' ), $label, $name ),
					'header' => $name . '__pipe',
					'type'   => 'text',
					'group'  => 'form',
				);
			}
		}

		$fields[] = array(
			'key'   => 'entry_id',
			'label' => __( 'Entry ID', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => 'date_created',
			'label' => __( 'Submission Date', 'form2sheet' ),
			'type'  => 'date',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_url',
			'label' => __( 'Page URL [_url]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_post_title',
			'label' => __( 'Post Title [_post_title]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_post_url',
			'label' => __( 'Post URL [_post_url]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_remote_ip',
			'label' => __( 'IP Address [_remote_ip]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_user_agent',
			'label' => __( 'User Agent [_user_agent]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_site_title',
			'label' => __( 'Site Title [_site_title]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_user_login',
			'label' => __( 'User Login [_user_login]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => '_user_email',
			'label' => __( 'User Email [_user_email]', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => 'form_id',
			'label' => __( 'Form ID', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => 'form_title',
			'label' => __( 'Form Title', 'form2sheet' ),
			'type'  => 'meta',
			'group' => 'meta',
		);
		$fields[] = array(
			'key'   => 'custom_value',
			'label' => __( 'Custom Value / Merge Template', 'form2sheet' ),
			'type'  => 'custom',
			'group' => 'custom',
		);

		return $fields;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 */
	public function count_entries( $form_id ) {
		global $wpdb;
		$logs_table = $wpdb->prefix . 'f2s_logs';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		return (int) $wpdb->get_var(
			$wpdb->prepare(
				"SELECT COUNT(*) FROM %i WHERE source_plugin = 'cf7' AND form_id = %d AND status = 'synced'",
				$logs_table,
				absint( $form_id )
			)
		);
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 * @param mixed $offset Entry offset.
	 * @param mixed $limit Maximum number of entries.
	 */
	public function get_entries( $form_id, $offset = 0, $limit = 20 ) {
		// Contact Form 7 does not store historical form submissions in its own database table.
		return array();
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $entry_id Entry ID.
	 */
	public function get_entry( $entry_id ) {
		return null;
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
		$key = (string) $key;

		switch ( $key ) {
			case 'entry_id':
				return isset( $entry['id'] ) ? (string) $entry['id'] : '';
			case 'date_created':
				if ( empty( $entry['date_created'] ) ) {
					return '';
				}
				$ts = strtotime( $entry['date_created'] . ' UTC' );
				return $ts ? wp_date( $date_format, $ts ) : (string) $entry['date_created'];
			case 'source_url':
			case '_url':
				return isset( $entry['meta']['_url'] ) ? (string) $entry['meta']['_url'] : ( isset( $entry['source_url'] ) ? (string) $entry['source_url'] : '' );
			case 'ip':
			case '_remote_ip':
				return isset( $entry['meta']['_remote_ip'] ) ? (string) $entry['meta']['_remote_ip'] : ( isset( $entry['ip'] ) ? (string) $entry['ip'] : '' );
			case 'user_id':
				return isset( $entry['user_id'] ) ? (string) $entry['user_id'] : '';
			case 'form_id':
				return isset( $entry['form_id'] ) ? (string) $entry['form_id'] : ( is_object( $form ) && isset( $form->id ) ? (string) $form->id : '' );
			case 'form_title':
				return is_object( $form ) && isset( $form->title ) ? (string) $form->title : '';
		}

		if ( isset( $entry['meta'] ) && is_array( $entry['meta'] ) && array_key_exists( $key, $entry['meta'] ) ) {
			return (string) $entry['meta'][ $key ];
		}

		$data = isset( $entry['data'] ) && is_array( $entry['data'] ) ? $entry['data'] : array();
		if ( array_key_exists( $key, $data ) ) {
			return $this->flatten_value( $data[ $key ] );
		}

		return '';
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
		$resolved = (string) $template;
		$data     = isset( $entry['data'] ) && is_array( $entry['data'] ) ? $entry['data'] : array();
		$meta     = isset( $entry['meta'] ) && is_array( $entry['meta'] ) ? $entry['meta'] : array();

		$built_in = array(
			'{entry_id}'     => isset( $entry['id'] ) ? (string) $entry['id'] : '',
			'{form_id}'      => isset( $entry['form_id'] ) ? (string) $entry['form_id'] : '',
			'{form_title}'   => is_object( $form ) && isset( $form->title ) ? (string) $form->title : '',
			'{date_created}' => $this->extract_entry_value( 'date_created', $form, $entry, $date_format ),
			'{date}'         => wp_date( $date_format ),
			'{source_url}'   => isset( $entry['source_url'] ) ? (string) $entry['source_url'] : '',
			'{ip}'           => isset( $entry['ip'] ) ? (string) $entry['ip'] : '',
		);

		$resolved = str_replace( array_keys( $built_in ), array_values( $built_in ), $resolved );

		return preg_replace_callback(
			'/\{([A-Za-z0-9_.\-]+)\}|\[([A-Za-z0-9_.\-]+)\]/',
			function ( $matches ) use ( $form, $entry, $data, $meta, $date_format ) {
				$k = ! empty( $matches[1] ) ? $matches[1] : $matches[2];
				if ( array_key_exists( $k, $data ) || array_key_exists( $k, $meta ) ) {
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
		// Contact Form 7 does not have an entry-note system in core.
	}

	/**
	 * Wrap WPCF7_ContactForm into a normalized stdClass with public id & title properties.
	 *
	 * @param WPCF7_ContactForm $cf7 CF7 instance.
	 * @return object
	 */
	private function normalize_form( WPCF7_ContactForm $cf7 ) {
		return (object) array(
			'id'       => absint( $cf7->id() ),
			'title'    => (string) $cf7->title(),
			'cf7_form' => $cf7,
		);
	}

	/**
	 * Scan all data-bearing CF7 shortcode tags from a form.
	 *
	 * @param WPCF7_ContactForm $cf7 CF7 instance.
	 * @return WPCF7_FormTag[]
	 */
	private function scan_data_tags( WPCF7_ContactForm $cf7 ) {
		if ( ! method_exists( $cf7, 'scan_form_tags' ) ) {
			return array();
		}

		$out = array();
		foreach ( (array) $cf7->scan_form_tags() as $tag ) {
			if ( empty( $tag->name ) ) {
				continue;
			}
			$base = isset( $tag->basetype ) ? strtolower( (string) $tag->basetype ) : '';
			if ( in_array( $base, self::NON_DATA_BASETYPES, true ) ) {
				continue;
			}
			$out[] = $tag;
		}

		return $out;
	}

	/**
	 * Infer a clean human-readable label for a CF7 tag from its surrounding <label> or tag name.
	 *
	 * @param string $tag_name CF7 tag name.
	 * @param string $template Raw CF7 form template markup.
	 * @return string
	 */
	private function infer_tag_label( $tag_name, $template ) {
		$quoted = preg_quote( $tag_name, '/' );
		if ( '' !== $template && preg_match_all( '/<label\b[^>]*>(.*?)<\/label>/is', $template, $blocks ) ) {
			$tag_pattern = '/\[[a-zA-Z0-9_-]+\*?\s+' . $quoted . '(?:\s+[^\]]*)?\]/';
			foreach ( $blocks[1] as $inner ) {
				if ( preg_match( $tag_pattern, $inner ) ) {
					$text = wp_strip_all_tags( preg_replace( '/\[[^\]]+\]/', '', $inner ) );
					$text = trim( preg_replace( '/\s+/', ' ', (string) $text ) );
					if ( '' !== $text ) {
						return $text;
					}
				}
			}
		}

		return ucwords( str_replace( array( '-', '_' ), ' ', $tag_name ) );
	}

	/**
	 * Flatten array/scalar CF7 field values into a clean spreadsheet string.
	 *
	 * @param mixed $val Raw value.
	 * @return string
	 */
	private function flatten_value( $val ) {
		if ( is_array( $val ) ) {
			$parts = array();
			array_walk_recursive(
				$val,
				static function ( $item ) use ( &$parts ) {
					$item = trim( (string) $item );
					if ( '' !== $item ) {
						$parts[] = $item;
					}
				}
			);
			return implode( ', ', $parts );
		}
		return is_scalar( $val ) ? trim( (string) $val ) : '';
	}

	/**
	 * Compare an extracted value against a conditional logic rule.
	 *
	 * @param string $actual   Actual entry value.
	 * @param string $operator Comparison operator.
	 * @param string $target   Rule target value.
	 * @return bool
	 */
	private function compare_values( $actual, $operator, $target ) {
		$a = strtolower( trim( (string) $actual ) );
		$t = strtolower( trim( (string) $target ) );

		switch ( $operator ) {
			case 'is':
				return $a === $t;
			case 'is_not':
				return $a !== $t;
			case 'contains':
				return '' !== $t && false !== strpos( $a, $t );
			case 'starts_with':
				return '' !== $t && 0 === strpos( $a, $t );
			case 'gt':
				return is_numeric( $actual ) && is_numeric( $target ) && (float) $actual > (float) $target;
			case 'lt':
				return is_numeric( $actual ) && is_numeric( $target ) && (float) $actual < (float) $target;
			case 'empty':
				return '' === trim( (string) $actual );
			case 'not_empty':
				return '' !== trim( (string) $actual );
			default:
				return true;
		}
	}
}
