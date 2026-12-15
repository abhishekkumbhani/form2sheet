<?php
/**
 * Gravity Forms Source Module for Form2Sheet.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Source_Gravity_Forms
 */
class F2S_Source_Gravity_Forms implements F2S_Source_Interface {

	/**
	 * Field types that do not store user-submitted data.
	 */
	const NON_DATA_TYPES = array( 'section', 'html', 'page', 'captcha' );

	/**
	 * {@inheritdoc}
	 */
	public function get_slug() {
		return 'gravityforms';
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_label() {
		return __( 'Gravity Forms', 'form2sheet' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_description() {
		return __( 'Real-time sync, entry status column, forms list badge, single-entry meta box, and conditional logic.', 'form2sheet' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function is_plugin_active() {
		return class_exists( 'GFForms' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function init() {
		add_action( 'gform_after_submission', array( $this, 'on_submission' ), 20, 2 );
		add_action( 'gform_loaded', array( $this, 'load_gf_addon' ), 5 );

		if ( did_action( 'gform_loaded' ) ) {
			$this->load_gf_addon();
		}
	}

	/**
	 * Forward Gravity Forms submission to the unified sync engine.
	 *
	 * @param array $entry Gravity Forms entry.
	 * @param array $form  Gravity Forms form.
	 */
	public function on_submission( $entry, $form ) {
		if ( empty( $form['id'] ) || empty( $entry['id'] ) ) {
			return;
		}
		if ( isset( $entry['status'] ) && 'spam' === $entry['status'] ) {
			return;
		}
		F2S_Sync_Engine::instance()->handle_submission( 'gravityforms', $entry, $form );
	}

	/**
	 * Register Gravity Forms Add-On Framework integration.
	 */
	public function load_gf_addon() {
		if ( ! class_exists( 'GFForms' ) || ! method_exists( 'GFForms', 'include_feed_addon_framework' ) ) {
			return;
		}
		GFForms::include_feed_addon_framework();
		if ( ! class_exists( 'F2S_GF_AddOn' ) ) {
			require_once F2S_PLUGIN_DIR . 'includes/modules/class-f2s-gf-addon.php';
			GFAddOn::register( 'F2S_GF_AddOn' );
		}
		if ( is_admin() ) {
			F2S_GF_AddOn::register_admin_hooks();
		}
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_forms() {
		if ( ! class_exists( 'GFAPI' ) ) {
			return array();
		}

		$forms = GFAPI::get_forms( true, false, 'title', 'ASC' );
		$out   = array();

		foreach ( (array) $forms as $form ) {
			$entry_count = method_exists( 'GFAPI', 'count_entries' ) ? (int) GFAPI::count_entries( $form['id'], array( 'status' => 'active' ) ) : 0;
			$out[]       = array(
				'id'          => (int) $form['id'],
				'title'       => $form['title'],
				'entry_count' => $entry_count,
				'field_count' => isset( $form['fields'] ) ? count( $form['fields'] ) : 0,
				'source'      => 'gravityforms',
			);
		}

		return $out;
	}

	/**
	 * {@inheritdoc}
	 */
	public function get_form_meta_map() {
		$map = array();
		if ( ! class_exists( 'GFAPI' ) ) {
			return $map;
		}
		$forms = GFAPI::get_forms( null );
		foreach ( (array) $forms as $form ) {
			$fid         = (int) $form['id'];
			$entry_count = method_exists( 'GFAPI', 'count_entries' ) ? (int) GFAPI::count_entries( $fid, array( 'status' => 'active' ) ) : 0;
			$map[ $fid ] = array(
				'title'   => $form['title'],
				'entries' => $entry_count,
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
		if ( ! class_exists( 'GFAPI' ) ) {
			return null;
		}
		$form = GFAPI::get_form( absint( $form_id ) );
		return $form ? $form : null;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 */
	public function get_form_fields( $form_id ) {
		if ( ! class_exists( 'GFAPI' ) ) {
			return array();
		}

		$form = GFAPI::get_form( absint( $form_id ) );
		if ( ! $form || empty( $form['fields'] ) ) {
			return array();
		}

		$fields = array();

		foreach ( $form['fields'] as $field ) {
			if ( in_array( $field->type, self::NON_DATA_TYPES, true ) ) {
				continue;
			}

			$label = ! empty( $field->label ) ? $field->label : sprintf(
				/* translators: %s: Field ID */
				__( 'Field #%s', 'form2sheet' ),
				$field->id
			);

			$fields[] = array(
				'key'   => (string) $field->id,
				'label' => $label,
				'type'  => $field->type,
				'group' => 'form',
			);

			if ( ! empty( $field->inputs ) && is_array( $field->inputs ) ) {
				foreach ( $field->inputs as $input ) {
					if ( ! empty( $input['isHidden'] ) ) {
						continue;
					}
					$sub_label = ! empty( $input['label'] ) ? $input['label'] : $input['id'];
					$fields[]  = array(
						'key'   => (string) $input['id'],
						'label' => $label . ' — ' . $sub_label,
						'type'  => $field->type . '_sub',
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
				'key'   => 'payment_status',
				'label' => __( 'Payment Status', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'payment_amount',
				'label' => __( 'Payment Amount', 'form2sheet' ),
				'type'  => 'meta',
				'group' => 'meta',
			),
			array(
				'key'   => 'transaction_id',
				'label' => __( 'Transaction ID', 'form2sheet' ),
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
		if ( ! class_exists( 'GFAPI' ) || ! method_exists( 'GFAPI', 'count_entries' ) ) {
			return 0;
		}
		return (int) GFAPI::count_entries( absint( $form_id ), array( 'status' => 'active' ) );
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $form_id Form ID.
	 * @param mixed $offset Entry offset.
	 * @param mixed $limit Maximum number of entries.
	 */
	public function get_entries( $form_id, $offset = 0, $limit = 20 ) {
		if ( ! class_exists( 'GFAPI' ) ) {
			return array();
		}
		$entries = GFAPI::get_entries(
			absint( $form_id ),
			array( 'status' => 'active' ),
			array(
				'key'       => 'id',
				'direction' => 'ASC',
			),
			array(
				'offset'    => absint( $offset ),
				'page_size' => absint( $limit ),
			)
		);
		return is_wp_error( $entries ) || ! is_array( $entries ) ? array() : $entries;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $entry_id Entry ID.
	 */
	public function get_entry( $entry_id ) {
		if ( ! class_exists( 'GFAPI' ) ) {
			return null;
		}
		$entry = GFAPI::get_entry( absint( $entry_id ) );
		return ( is_wp_error( $entry ) || ! is_array( $entry ) ) ? null : $entry;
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
				return isset( $form['title'] ) ? (string) $form['title'] : '';
			case 'source_url':
				return isset( $entry['source_url'] ) ? (string) $entry['source_url'] : '';
			case 'ip':
				return isset( $entry['ip'] ) ? (string) $entry['ip'] : '';
			case 'created_by':
				if ( empty( $entry['created_by'] ) ) {
					return __( 'Guest', 'form2sheet' );
				}
				$user = get_userdata( absint( $entry['created_by'] ) );
				return $user ? $user->user_login . ' (' . $user->user_email . ')' : (string) $entry['created_by'];
			case 'payment_status':
				return isset( $entry['payment_status'] ) ? (string) $entry['payment_status'] : '';
			case 'payment_amount':
				return isset( $entry['payment_amount'] ) ? (string) $entry['payment_amount'] : '';
			case 'transaction_id':
				return isset( $entry['transaction_id'] ) ? (string) $entry['transaction_id'] : '';
		}

		$field = class_exists( 'GFFormsModel' ) ? GFFormsModel::get_field( $form, $key ) : null;
		if ( ! $field ) {
			return isset( $entry[ $key ] ) ? (string) $entry[ $key ] : '';
		}

		if ( false !== strpos( (string) $key, '.' ) ) {
			return isset( $entry[ $key ] ) ? (string) $entry[ $key ] : '';
		}

		$raw = rgar( $entry, (string) $field->id );

		switch ( $field->type ) {
			case 'date':
				if ( '' === (string) $raw ) {
					return '';
				}
				$date_only_fmt = F2S_Field_Mapper::get_date_only_format( $date_format );
				try {
					$dt = new DateTimeImmutable( (string) $raw, new DateTimeZone( 'UTC' ) );
					return $dt->format( $date_only_fmt );
				} catch ( Exception $e ) {
					return (string) $raw;
				}

			case 'fileupload':
				if ( empty( $raw ) ) {
					return '';
				}
				if ( ! empty( $field->multipleFiles ) ) { // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- Gravity Forms field API property.
					$files = json_decode( (string) $raw, true );
					return is_array( $files ) ? implode( ', ', $files ) : (string) $raw;
				}
				return (string) $raw;

			case 'checkbox':
				if ( ! empty( $field->inputs ) && is_array( $field->inputs ) ) {
					$selected = array();
					foreach ( $field->inputs as $input ) {
						$val = rgar( $entry, (string) $input['id'] );
						if ( '' !== (string) $val ) {
							$selected[] = $val;
						}
					}
					return implode( ', ', $selected );
				}
				return (string) $raw;

			case 'multiselect':
				$decoded = json_decode( (string) $raw, true );
				return is_array( $decoded ) ? implode( ', ', $decoded ) : (string) $raw;

			case 'list':
				// Submission values are user-controlled; never instantiate serialized PHP objects.
				$items = is_string( $raw ) && is_serialized( $raw )
					? @unserialize( trim( $raw ), array( 'allowed_classes' => false ) ) // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_unserialize, WordPress.PHP.NoSilencedErrors.Discouraged -- List submissions use PHP serialization; object instantiation is disabled and malformed values are suppressed.
					: $raw;
				if ( is_array( $items ) ) {
					$rows = array();
					foreach ( $items as $item ) {
						$rows[] = is_array( $item ) ? implode( ' | ', array_filter( $item, 'strlen' ) ) : (string) $item;
					}
					return implode( '; ', $rows );
				}
				return (string) $raw;

			case 'name':
			case 'address':
				if ( method_exists( $field, 'get_value_export' ) ) {
					return trim( (string) $field->get_value_export( $entry, (string) $field->id, true ) );
				}
				return (string) $raw;

			case 'consent':
				return ! empty( $entry[ $field->id . '.1' ] ) ? __( 'Yes', 'form2sheet' ) : __( 'No', 'form2sheet' );

			default:
				if ( method_exists( $field, 'get_value_export' ) ) {
					$exported = $field->get_value_export( $entry, (string) $field->id, true );
					if ( is_string( $exported ) && '' !== $exported ) {
						return $exported;
					}
				}
				return (string) $raw;
		}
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

		$resolved = $template;
		if ( class_exists( 'GFCommon' ) ) {
			$resolved = GFCommon::replace_variables( $template, $form, $entry, false, false, false, 'text' );
		}

		$date_str = '';
		if ( ! empty( $entry['date_created'] ) ) {
			$ts       = strtotime( $entry['date_created'] . ' UTC' );
			$date_str = $ts ? wp_date( $date_format, $ts ) : (string) $entry['date_created'];
		}

		return str_replace(
			array( '{entry_id}', '{form_id}', '{form_title}', '{date_created}', '{source_url}', '{ip}' ),
			array(
				isset( $entry['id'] ) ? (string) $entry['id'] : '',
				isset( $form['id'] ) ? (string) $form['id'] : '',
				isset( $form['title'] ) ? (string) $form['title'] : '',
				$date_str,
				isset( $entry['source_url'] ) ? (string) $entry['source_url'] : '',
				isset( $entry['ip'] ) ? (string) $entry['ip'] : '',
			),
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
		$logic = is_array( $feed['conditional_logic'] ) ? $feed['conditional_logic'] : json_decode( (string) $feed['conditional_logic'], true );
		if ( empty( $logic['enabled'] ) || empty( $logic['rules'] ) ) {
			return true;
		}

		if ( class_exists( 'GFCommon' ) ) {
			$gf_logic = array(
				'actionType' => 'show',
				'logicType'  => ! empty( $logic['logic_type'] ) && 'any' === $logic['logic_type'] ? 'any' : 'all',
				'rules'      => array(),
			);

			foreach ( $logic['rules'] as $rule ) {
				if ( empty( $rule['field_id'] ) ) {
					continue;
				}
				$gf_logic['rules'][] = array(
					'fieldId'  => $rule['field_id'],
					'operator' => ! empty( $rule['operator'] ) ? $rule['operator'] : 'is',
					'value'    => isset( $rule['value'] ) ? $rule['value'] : '',
				);
			}

			if ( empty( $gf_logic['rules'] ) ) {
				return true;
			}

			return (bool) GFCommon::evaluate_conditional_logic( $gf_logic, $form, $entry );
		}

		return true;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @param mixed $entry_id Entry ID.
	 * @param mixed $note Entry note.
	 */
	public function add_entry_note( $entry_id, $note ) {
		if ( ! $entry_id || ! class_exists( 'GFAPI' ) ) {
			return;
		}
		GFAPI::add_note( absint( $entry_id ), 0, 'Form2Sheet', $note );
	}
}
