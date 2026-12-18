<?php
/**
 * Smart Form Field Mapping, Auto-Detection, Date Normalization & Formula Protection.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Field_Mapper
 */
class F2S_Field_Mapper {

	/**
	 * Get mappable fields for any source plugin & form ID.
	 *
	 * @param string $source_plugin Source plugin slug.
	 * @param int    $form_id       Form ID.
	 * @return array
	 */
	public static function get_form_fields( $source_plugin, $form_id ) {
		$adapter = F2S_Module_Manager::instance()->get_adapter( $source_plugin );
		if ( ! $adapter ) {
			return array();
		}
		return $adapter->get_form_fields( absint( $form_id ) );
	}

	/**
	 * Build an ordered row of values matching the sheet columns from a feed's mapping.
	 *
	 * @param array $feed  Feed record.
	 * @param mixed $form  Form object/array.
	 * @param array $entry Normalized entry array.
	 * @return array
	 */
	public static function build_row_values( $feed, $form, $entry ) {
		$source_plugin = ! empty( $feed['source_plugin'] ) ? $feed['source_plugin'] : 'gravityforms';
		$adapter       = F2S_Module_Manager::instance()->get_adapter( $source_plugin );
		if ( ! $adapter ) {
			return array();
		}

		$mapping  = is_array( $feed['field_mapping'] ) ? $feed['field_mapping'] : json_decode( (string) $feed['field_mapping'], true );
		$settings = is_array( $feed['settings'] ) ? $feed['settings'] : json_decode( (string) $feed['settings'], true );

		if ( ! is_array( $mapping ) ) {
			return array();
		}

		$general     = get_option( 'f2s_general_settings', array() );
		$date_format = ! empty( $settings['date_format'] )
			? $settings['date_format']
			: ( ! empty( $general['date_format'] ) ? $general['date_format'] : 'd/m/Y h:i:s A' );

		$max_index = 0;
		foreach ( $mapping as $col ) {
			if ( isset( $col['column_index'] ) && (int) $col['column_index'] > $max_index ) {
				$max_index = (int) $col['column_index'];
			}
		}

		$row = array_fill( 0, $max_index + 1, '' );

		foreach ( $mapping as $col ) {
			$col_idx    = isset( $col['column_index'] ) ? absint( $col['column_index'] ) : 0;
			$source_key = isset( $col['source_key'] ) ? (string) $col['source_key'] : '';
			$custom_val = isset( $col['custom_value'] ) ? (string) $col['custom_value'] : '';

			if ( '' === $source_key ) {
				continue;
			}

			if ( 'custom_value' === $source_key ) {
				$value = $adapter->resolve_custom_value( $custom_val, $form, $entry, $date_format );
			} else {
				$value = $adapter->extract_entry_value( $source_key, $form, $entry, $date_format );
			}

			$row[ $col_idx ] = self::sanitize_cell_value( $value );
		}

		return $row;
	}

	/**
	 * Strip time format tokens from a PHP date/time format for date-only fields.
	 *
	 * @param string $date_format PHP date/time format string.
	 * @return string
	 */
	public static function get_date_only_format( $date_format ) {
		$date_only_fmt = trim( preg_replace( '/[\s,:\-]*[hHgGisaA]+[\s,:\-]*/', ' ', (string) $date_format ) );
		$date_only_fmt = trim( preg_replace( '/\s+/', ' ', $date_only_fmt ), " \t\n\r\0\x0B:," );
		return '' !== $date_only_fmt ? $date_only_fmt : 'd/m/Y';
	}

	/**
	 * Protect against Google Sheets formula injection (CSV/spreadsheet injection).
	 *
	 * @param string $value Cell value.
	 * @return string
	 */
	public static function sanitize_cell_value( $value ) {
		$str = (string) $value;
		if ( '' === $str ) {
			return '';
		}

		$first          = $str[0];
		$formula_value  = ltrim( $str, " \t\n\r\0\x0B" );
		$formula_prefix = '' !== $formula_value ? $formula_value[0] : '';

		// Prefix potentially dangerous formulas even when whitespace hides the leading character.
		if ( in_array( $first, array( "\t", "\n", "\r", "\0", "\x0B" ), true ) || in_array( $formula_prefix, array( '=', '@' ), true ) ) {
			return "'" . $str;
		}

		if ( in_array( $formula_prefix, array( '+', '-' ), true ) && ! preg_match( '/^[+-]\s*\d[\d\s\-().]*$/', $formula_value ) ) {
			return "'" . $str;
		}

		return $str;
	}

	/**
	 * Automatically map existing Google Sheet headers to form fields by fuzzy label/key match.
	 *
	 * @param array  $sheet_headers Sheet headers from Row 1.
	 * @param string $source_plugin Source plugin slug.
	 * @param int    $form_id       Form ID.
	 * @return array
	 */
	public static function auto_map_headers( $sheet_headers, $source_plugin, $form_id ) {
		$form_fields = self::get_form_fields( $source_plugin, $form_id );
		$mapping     = array();

		$lookup = array();
		foreach ( $form_fields as $ff ) {
			if ( 'custom_value' === $ff['key'] ) {
				continue;
			}
			$norm            = self::normalize_label( $ff['label'] );
			$lookup[ $norm ] = $ff['key'];
			$lookup[ self::normalize_label( $ff['key'] ) ] = $ff['key'];
		}

		foreach ( $sheet_headers as $header ) {
			$norm_header = self::normalize_label( $header['name'] );
			$matched_key = '';

			if ( isset( $lookup[ $norm_header ] ) ) {
				$matched_key = $lookup[ $norm_header ];
			} else {
				foreach ( $lookup as $norm_field => $field_key ) {
					if ( '' !== $norm_header && '' !== $norm_field && ( false !== strpos( $norm_field, $norm_header ) || false !== strpos( $norm_header, $norm_field ) ) ) {
						$matched_key = $field_key;
						break;
					}
				}
			}

			$mapping[] = array(
				'column_index' => (int) $header['index'],
				'column'       => $header['column'],
				'sheet_header' => $header['name'],
				'source_key'   => $matched_key,
				'custom_value' => '',
			);
		}

		return $mapping;
	}

	/**
	 * Normalize label.
	 *
	 * @param mixed $str Str.
	 * @return mixed Result of normalize label.
	 */
	private static function normalize_label( $str ) {
		return preg_replace( '/[^a-z0-9]/', '', strtolower( (string) $str ) );
	}
}
