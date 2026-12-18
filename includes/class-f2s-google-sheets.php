<?php
/**
 * Google Sheets API v4 & Google Drive API v3 client.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Google_Sheets
 */
class F2S_Google_Sheets {

	const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
	const DRIVE_BASE  = 'https://www.googleapis.com/drive/v3/files';

	/**
	 * Request.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $url Request URL.
	 * @param mixed $method HTTP method.
	 * @param mixed $body Request body.
	 * @return mixed Result of request.
	 */
	private static function request( $account_id, $url, $method = 'GET', $body = null ) {
		$token = F2S_Google_OAuth::get_valid_access_token( $account_id );
		if ( is_wp_error( $token ) ) {
			return $token;
		}

		$response = self::execute_http( $token, $url, $method, $body );
		if ( is_wp_error( $response ) ) {
			return $response;
		}

		$status = wp_remote_retrieve_response_code( $response );

		if ( 401 === $status ) {
			$token = F2S_Google_OAuth::get_valid_access_token( $account_id, true );
			if ( is_wp_error( $token ) ) {
				return $token;
			}
			$response = self::execute_http( $token, $url, $method, $body );
			if ( is_wp_error( $response ) ) {
				return $response;
			}
			$status = wp_remote_retrieve_response_code( $response );
		}

		$decoded = json_decode( wp_remote_retrieve_body( $response ), true );

		if ( $status < 200 || $status >= 300 ) {
			$message = isset( $decoded['error']['message'] )
				? sanitize_text_field( (string) $decoded['error']['message'] )
				: sprintf(
					/* translators: %d: HTTP status code */
					__( 'Google API returned HTTP %d', 'form2sheet' ),
					$status
				);
			return new WP_Error( 'f2s_google_api_error', $message, array( 'status' => $status ) );
		}

		return is_array( $decoded ) ? $decoded : array();
	}

	/**
	 * Execute http.
	 *
	 * @param mixed $token OAuth access token.
	 * @param mixed $url Request URL.
	 * @param mixed $method HTTP method.
	 * @param mixed $body Request body.
	 * @return mixed Result of execute http.
	 */
	private static function execute_http( $token, $url, $method, $body ) {
		$args = array(
			'method'  => $method,
			'timeout' => 25,
			'headers' => array(
				'Authorization' => 'Bearer ' . $token,
				'Accept'        => 'application/json',
			),
		);

		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json; charset=utf-8';
			$args['body']                    = wp_json_encode( $body );
		}

		return wp_remote_request( $url, $args );
	}

	/**
	 * List spreadsheets.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $search Search.
	 * @return mixed Result of list spreadsheets.
	 */
	public static function list_spreadsheets( $account_id, $search = '' ) {
		$q = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
		if ( '' !== trim( (string) $search ) ) {
			$escaped = str_replace( array( '\\', "'" ), array( '\\\\', "\\'" ), trim( (string) $search ) );
			$q      .= " and name contains '{$escaped}'";
		}

		$url = add_query_arg(
			array(
				'q'                         => $q,
				'pageSize'                  => 50,
				'orderBy'                   => 'modifiedTime desc',
				'fields'                    => 'files(id,name,modifiedTime,webViewLink)',
				'supportsAllDrives'         => 'true',
				'includeItemsFromAllDrives' => 'true',
			),
			self::DRIVE_BASE
		);

		$result = self::request( $account_id, $url );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$files = array();
		if ( ! empty( $result['files'] ) && is_array( $result['files'] ) ) {
			foreach ( $result['files'] as $file ) {
				if ( ! is_array( $file ) || empty( $file['id'] ) ) {
					continue;
				}
				$fid = sanitize_text_field( (string) $file['id'] );
				if ( ! preg_match( '/^[A-Za-z0-9_-]{5,128}$/', $fid ) ) {
					continue;
				}
				$files[] = array(
					'id'           => $fid,
					'name'         => isset( $file['name'] ) ? sanitize_text_field( (string) $file['name'] ) : '',
					'modifiedTime' => isset( $file['modifiedTime'] ) ? sanitize_text_field( (string) $file['modifiedTime'] ) : '',
					'webViewLink'  => isset( $file['webViewLink'] ) ? esc_url_raw( (string) $file['webViewLink'] ) : '',
				);
			}
		}

		return $files;
	}

	/**
	 * Get spreadsheet.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @return mixed Result of get spreadsheet.
	 */
	public static function get_spreadsheet( $account_id, $spreadsheet_id ) {
		$spreadsheet_id = (string) $spreadsheet_id;
		if ( ! preg_match( '/^[A-Za-z0-9_-]{5,128}$/', $spreadsheet_id ) ) {
			return new WP_Error( 'f2s_invalid_spreadsheet_id', __( 'Invalid Google Spreadsheet ID.', 'form2sheet' ) );
		}

		$url = add_query_arg(
			array(
				'fields' => 'spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(sheetId,title,index,gridProperties)',
			),
			self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id )
		);

		$result = self::request( $account_id, $url );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$sheets = array();
		if ( ! empty( $result['sheets'] ) && is_array( $result['sheets'] ) ) {
			foreach ( $result['sheets'] as $sheet ) {
				$props    = isset( $sheet['properties'] ) && is_array( $sheet['properties'] ) ? $sheet['properties'] : array();
				$sheets[] = array(
					'sheet_id' => isset( $props['sheetId'] ) ? absint( $props['sheetId'] ) : 0,
					'title'    => isset( $props['title'] ) ? sanitize_text_field( (string) $props['title'] ) : '',
					'index'    => isset( $props['index'] ) ? absint( $props['index'] ) : 0,
				);
			}
		}

		return array(
			'id'     => isset( $result['spreadsheetId'] ) ? sanitize_text_field( (string) $result['spreadsheetId'] ) : $spreadsheet_id,
			'title'  => isset( $result['properties']['title'] ) ? sanitize_text_field( (string) $result['properties']['title'] ) : '',
			'url'    => isset( $result['spreadsheetUrl'] ) ? esc_url_raw( (string) $result['spreadsheetUrl'] ) : '',
			'sheets' => $sheets,
		);
	}

	/**
	 * Get sheet headers.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @return mixed Result of get sheet headers.
	 */
	public static function get_sheet_headers( $account_id, $spreadsheet_id, $sheet_name ) {
		if ( ! preg_match( '/^[A-Za-z0-9_-]{5,128}$/', (string) $spreadsheet_id ) ) {
			return new WP_Error( 'f2s_invalid_spreadsheet_id', __( 'Invalid Google Spreadsheet ID.', 'form2sheet' ) );
		}
		$range  = self::format_a1_range( $sheet_name, '1:1' );
		$url    = self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . '/values/' . rawurlencode( $range );
		$result = self::request( $account_id, $url );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$row     = isset( $result['values'][0] ) && is_array( $result['values'][0] ) ? $result['values'][0] : array();
		$headers = array();

		foreach ( $row as $index => $label ) {
			$headers[] = array(
				'index'  => (int) $index,
				'column' => self::index_to_column_letter( $index ),
				'name'   => sanitize_text_field( trim( (string) $label ) ),
			);
		}

		return $headers;
	}

	/**
	 * Validate spreadsheet id.
	 *
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @return mixed Result of validate spreadsheet id.
	 */
	private static function validate_spreadsheet_id( $spreadsheet_id ) {
		if ( ! preg_match( '/^[A-Za-z0-9_-]{5,128}$/', (string) $spreadsheet_id ) ) {
			return new WP_Error( 'f2s_invalid_spreadsheet_id', __( 'Invalid Google Spreadsheet ID.', 'form2sheet' ) );
		}
		return true;
	}

	/**
	 * Create headers.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $headers Headers.
	 * @return mixed Result of create headers.
	 */
	public static function create_headers( $account_id, $spreadsheet_id, $sheet_name, $headers ) {
		$valid = self::validate_spreadsheet_id( $spreadsheet_id );
		if ( is_wp_error( $valid ) ) {
			return $valid;
		}
		$range = self::format_a1_range( $sheet_name, 'A1' );
		$url   = add_query_arg(
			array( 'valueInputOption' => 'USER_ENTERED' ),
			self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . '/values/' . rawurlencode( $range )
		);

		return self::request(
			$account_id,
			$url,
			'PUT',
			array(
				'range'          => $range,
				'majorDimension' => 'ROWS',
				'values'         => array( array_values( $headers ) ),
			)
		);
	}

	/**
	 * Set cell value.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $cell Cell.
	 * @param mixed $value Value to process.
	 * @return mixed Result of set cell value.
	 */
	public static function set_cell_value( $account_id, $spreadsheet_id, $sheet_name, $cell, $value ) {
		$valid = self::validate_spreadsheet_id( $spreadsheet_id );
		if ( is_wp_error( $valid ) ) {
			return $valid;
		}
		$range = self::format_a1_range( $sheet_name, $cell );
		$url   = add_query_arg(
			array( 'valueInputOption' => 'USER_ENTERED' ),
			self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . '/values/' . rawurlencode( $range )
		);

		return self::request(
			$account_id,
			$url,
			'PUT',
			array(
				'range'          => $range,
				'majorDimension' => 'ROWS',
				'values'         => array( array( (string) $value ) ),
			)
		);
	}

	/**
	 * Delete a single column from a worksheet by 0-based column index.
	 *
	 * @param int    $account_id     Account ID.
	 * @param string $spreadsheet_id Spreadsheet ID.
	 * @param string $sheet_name     Worksheet title.
	 * @param int    $col_index      0-based column index.
	 * @return array|WP_Error
	 */
	public static function delete_column( $account_id, $spreadsheet_id, $sheet_name, $col_index ) {
		$meta = self::get_spreadsheet( $account_id, $spreadsheet_id );
		if ( is_wp_error( $meta ) ) {
			return $meta;
		}

		$sheet_id = null;
		foreach ( $meta['sheets'] as $sheet ) {
			if ( $sheet['title'] === $sheet_name ) {
				$sheet_id = (int) $sheet['sheet_id'];
				break;
			}
		}

		if ( null === $sheet_id ) {
			return new WP_Error( 'f2s_sheet_not_found', __( 'Worksheet not found in spreadsheet.', 'form2sheet' ) );
		}

		$col_index = max( 0, absint( $col_index ) );
		$batch_url = self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . ':batchUpdate';

		return self::request(
			$account_id,
			$batch_url,
			'POST',
			array(
				'requests' => array(
					array(
						'deleteDimension' => array(
							'range' => array(
								'sheetId'    => $sheet_id,
								'dimension'  => 'COLUMNS',
								'startIndex' => $col_index,
								'endIndex'   => $col_index + 1,
							),
						),
					),
				),
			)
		);
	}

	/**
	 * Set and freeze header row.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $headers Headers.
	 * @param mixed $options Options.
	 * @return mixed Result of set and freeze header row.
	 */
	public static function set_and_freeze_header_row( $account_id, $spreadsheet_id, $sheet_name, $headers, $options = array() ) {
		$opts = wp_parse_args(
			$options,
			array(
				'freeze_header' => true,
				'bold_header'   => true,
				'header_bg'     => true,
				'auto_resize'   => true,
				'insert_above'  => true,
			)
		);

		$meta = self::get_spreadsheet( $account_id, $spreadsheet_id );
		if ( is_wp_error( $meta ) ) {
			return $meta;
		}

		$sheet_id = null;
		foreach ( $meta['sheets'] as $sheet ) {
			if ( $sheet['title'] === $sheet_name ) {
				$sheet_id = (int) $sheet['sheet_id'];
				break;
			}
		}

		if ( null === $sheet_id ) {
			return new WP_Error( 'f2s_sheet_not_found', __( 'Worksheet not found in spreadsheet.', 'form2sheet' ) );
		}

		$existing_headers = self::get_sheet_headers( $account_id, $spreadsheet_id, $sheet_name );
		if ( is_wp_error( $existing_headers ) ) {
			return $existing_headers;
		}

		$existing_names   = array_map(
			static function ( $h ) {
				return trim( (string) $h['name'] );
			},
			$existing_headers
		);
		$has_top_row_data = ! empty( array_filter( $existing_names, 'strlen' ) );
		$target_names     = array_map(
			static function ( $h ) {
				return trim( (string) $h );
			},
			array_values( $headers )
		);
		$already_matches  = $has_top_row_data && array_slice( $existing_names, 0, count( $target_names ) ) === $target_names;
		$col_count        = max( 1, count( $target_names ) );

		$requests = array();
		if ( ! empty( $opts['insert_above'] ) && $has_top_row_data && ! $already_matches ) {
			$requests[] = array(
				'insertDimension' => array(
					'range'             => array(
						'sheetId'    => $sheet_id,
						'dimension'  => 'ROWS',
						'startIndex' => 0,
						'endIndex'   => 1,
					),
					'inheritFromBefore' => false,
				),
			);
		}

		// Always apply the selected freeze state (1 = freeze Row 1, 0 = unfreeze).
		$requests[] = array(
			'updateSheetProperties' => array(
				'properties' => array(
					'sheetId'        => $sheet_id,
					'gridProperties' => array(
						'frozenRowCount' => ! empty( $opts['freeze_header'] ) ? 1 : 0,
					),
				),
				'fields'     => 'gridProperties.frozenRowCount',
			),
		);

		// Clear any existing Row 1 formatting across the entire row before applying the new options.
		$requests[] = array(
			'repeatCell' => array(
				'range'  => array(
					'sheetId'       => $sheet_id,
					'startRowIndex' => 0,
					'endRowIndex'   => 1,
				),
				'cell'   => (object) array(),
				'fields' => 'userEnteredFormat',
			),
		);

		// Clear stale Row 1 cell values when replacing headers so trailing columns do not linger.
		if ( ! $already_matches ) {
			$requests[] = array(
				'updateCells' => array(
					'range'  => array(
						'sheetId'       => $sheet_id,
						'startRowIndex' => 0,
						'endRowIndex'   => 1,
					),
					'fields' => 'userEnteredValue',
				),
			);
		}

		if ( ! empty( $opts['bold_header'] ) || ! empty( $opts['header_bg'] ) ) {
			$cell_format = array();
			$fields      = array();
			if ( ! empty( $opts['bold_header'] ) ) {
				$cell_format['textFormat'] = array( 'bold' => true );
				$fields[]                  = 'userEnteredFormat.textFormat.bold';
			}
			if ( ! empty( $opts['header_bg'] ) ) {
				$cell_format['backgroundColor'] = array(
					'red'   => 0.92,
					'green' => 0.98,
					'blue'  => 0.95,
				);
				$fields[]                       = 'userEnteredFormat.backgroundColor';
			}
			$requests[] = array(
				'repeatCell' => array(
					'range'  => array(
						'sheetId'          => $sheet_id,
						'startRowIndex'    => 0,
						'endRowIndex'      => 1,
						'startColumnIndex' => 0,
						'endColumnIndex'   => $col_count,
					),
					'cell'   => array( 'userEnteredFormat' => $cell_format ),
					'fields' => implode( ',', $fields ),
				),
			);

			// Explicitly keep Row 2+ unbolded and unshaded so data rows never inherit Row 1 formatting.
			$body_format = array();
			$body_fields = array();
			if ( ! empty( $opts['bold_header'] ) ) {
				$body_format['textFormat'] = array( 'bold' => false );
				$body_fields[]             = 'userEnteredFormat.textFormat.bold';
			}
			if ( ! empty( $opts['header_bg'] ) ) {
				$body_format['backgroundColor'] = array(
					'red'   => 1,
					'green' => 1,
					'blue'  => 1,
				);
				$body_fields[]                  = 'userEnteredFormat.backgroundColor';
			}
			if ( ! empty( $body_fields ) ) {
				$requests[] = array(
					'repeatCell' => array(
						'range'  => array(
							'sheetId'          => $sheet_id,
							'startRowIndex'    => 1,
							'endRowIndex'      => 2,
							'startColumnIndex' => 0,
							'endColumnIndex'   => $col_count,
						),
						'cell'   => array( 'userEnteredFormat' => $body_format ),
						'fields' => implode( ',', $body_fields ),
					),
				);
			}
		}

		$batch_url = self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . ':batchUpdate';
		if ( ! empty( $requests ) ) {
			$batch_res = self::request( $account_id, $batch_url, 'POST', array( 'requests' => $requests ) );
			if ( is_wp_error( $batch_res ) ) {
				return $batch_res;
			}
		}

		if ( ! $already_matches ) {
			$write_res = self::create_headers( $account_id, $spreadsheet_id, $sheet_name, $target_names );
			if ( is_wp_error( $write_res ) ) {
				return $write_res;
			}
		}

		if ( ! empty( $opts['auto_resize'] ) ) {
			$resize_requests = array();
			foreach ( array_values( $target_names ) as $col_idx => $hdr_text ) {
				$char_len          = function_exists( 'mb_strlen' ) ? mb_strlen( (string) $hdr_text, 'UTF-8' ) : strlen( (string) $hdr_text );
				$pixel_size        = max( 130, min( 420, ( $char_len * 10 ) + 44 ) );
				$resize_requests[] = array(
					'updateDimensionProperties' => array(
						'range'      => array(
							'sheetId'    => $sheet_id,
							'dimension'  => 'COLUMNS',
							'startIndex' => $col_idx,
							'endIndex'   => $col_idx + 1,
						),
						'properties' => array(
							'pixelSize' => $pixel_size,
						),
						'fields'     => 'pixelSize',
					),
				);
			}
			if ( ! empty( $resize_requests ) ) {
				self::request( $account_id, $batch_url, 'POST', array( 'requests' => $resize_requests ) );
			}
		}

		return array(
			'inserted_row' => ( ! empty( $opts['insert_above'] ) && $has_top_row_data && ! $already_matches ),
			'frozen'       => ! empty( $opts['freeze_header'] ),
		);
	}

	/**
	 * Format date columns.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $column_indices Column indices.
	 * @param mixed $php_format Php format.
	 * @return mixed Result of format date columns.
	 */
	public static function format_date_columns( $account_id, $spreadsheet_id, $sheet_name, $column_indices, $php_format = 'd/m/Y h:i:s A' ) {
		$column_indices = array_values( array_unique( array_map( 'absint', (array) $column_indices ) ) );
		if ( empty( $column_indices ) ) {
			return true;
		}

		$meta = self::get_spreadsheet( $account_id, $spreadsheet_id );
		if ( is_wp_error( $meta ) ) {
			return $meta;
		}

		$sheet_id = null;
		foreach ( $meta['sheets'] as $sheet ) {
			if ( $sheet['title'] === $sheet_name ) {
				$sheet_id = (int) $sheet['sheet_id'];
				break;
			}
		}

		if ( null === $sheet_id ) {
			return new WP_Error( 'f2s_sheet_not_found', __( 'Worksheet not found in spreadsheet.', 'form2sheet' ) );
		}

		$pattern  = self::php_date_format_to_sheets_pattern( $php_format );
		$has_time = (bool) preg_match( '/[HhGgisAa]/', (string) $php_format );
		$type     = $has_time ? 'DATE_TIME' : 'DATE';

		$requests = array();
		foreach ( $column_indices as $col_idx ) {
			$requests[] = array(
				'repeatCell' => array(
					'range'  => array(
						'sheetId'          => $sheet_id,
						'startRowIndex'    => 1,
						'startColumnIndex' => $col_idx,
						'endColumnIndex'   => $col_idx + 1,
					),
					'cell'   => array(
						'userEnteredFormat' => array(
							'numberFormat' => array(
								'type'    => $type,
								'pattern' => $pattern,
							),
						),
					),
					'fields' => 'userEnteredFormat.numberFormat',
				),
			);
		}

		$batch_url = self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . ':batchUpdate';
		return self::request( $account_id, $batch_url, 'POST', array( 'requests' => $requests ) );
	}

	/**
	 * Reorder columns by headers.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $target_headers Target headers.
	 * @return mixed Result of reorder columns by headers.
	 */
	public static function reorder_columns_by_headers( $account_id, $spreadsheet_id, $sheet_name, $target_headers ) {
		$meta = self::get_spreadsheet( $account_id, $spreadsheet_id );
		if ( is_wp_error( $meta ) ) {
			return $meta;
		}

		$sheet_id = null;
		foreach ( $meta['sheets'] as $sheet ) {
			if ( $sheet['title'] === $sheet_name ) {
				$sheet_id = (int) $sheet['sheet_id'];
				break;
			}
		}

		if ( null === $sheet_id ) {
			return new WP_Error( 'f2s_sheet_not_found', __( 'Worksheet not found in spreadsheet.', 'form2sheet' ) );
		}

		$current_headers = self::get_sheet_headers( $account_id, $spreadsheet_id, $sheet_name );
		if ( is_wp_error( $current_headers ) ) {
			return $current_headers;
		}

		$current_names = array_map(
			static function ( $h ) {
				return trim( (string) $h['name'] );
			},
			$current_headers
		);
		$requests      = array();
		$working       = $current_names;

		foreach ( array_values( $target_headers ) as $dest_idx => $header_name ) {
			$needle = trim( (string) $header_name );
			if ( '' === $needle ) {
				continue;
			}
			$src_idx = array_search( $needle, $working, true );
			if ( false === $src_idx ) {
				$norm_needle = preg_replace( '/\s+/', ' ', $needle );
				foreach ( $working as $w_idx => $w_name ) {
					if ( preg_replace( '/\s+/', ' ', (string) $w_name ) === $norm_needle ) {
						$src_idx = $w_idx;
						break;
					}
				}
			}

			if ( false === $src_idx || $src_idx === $dest_idx ) {
				continue;
			}

			$api_dest   = $src_idx < $dest_idx ? $dest_idx + 1 : $dest_idx;
			$requests[] = array(
				'moveDimension' => array(
					'source'           => array(
						'sheetId'    => $sheet_id,
						'dimension'  => 'COLUMNS',
						'startIndex' => (int) $src_idx,
						'endIndex'   => (int) $src_idx + 1,
					),
					'destinationIndex' => (int) $api_dest,
				),
			);

			$moved = array_splice( $working, $src_idx, 1 );
			array_splice( $working, $dest_idx, 0, $moved );
		}

		if ( empty( $requests ) ) {
			return true;
		}

		$batch_url = self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . ':batchUpdate';
		return self::request( $account_id, $batch_url, 'POST', array( 'requests' => $requests ) );
	}

	/**
	 * Php date format to sheets pattern.
	 *
	 * @param mixed $php_format Php format.
	 * @return mixed Result of php date format to sheets pattern.
	 */
	public static function php_date_format_to_sheets_pattern( $php_format ) {
		$map = array(
			'd' => 'dd',
			'j' => 'd',
			'm' => 'MM',
			'n' => 'M',
			'M' => 'mmm',
			'F' => 'mmmm',
			'Y' => 'yyyy',
			'y' => 'yy',
			'H' => 'HH',
			'G' => 'H',
			'h' => 'hh',
			'g' => 'h',
			'i' => 'mm',
			's' => 'ss',
			'A' => 'am/pm',
			'a' => 'am/pm',
		);

		$pattern = '';
		$len     = strlen( (string) $php_format );
		for ( $i = 0; $i < $len; $i++ ) {
			$ch = $php_format[ $i ];
			if ( '\\' === $ch && ( $i + 1 ) < $len ) {
				$pattern .= '"' . $php_format[ ++$i ] . '"';
				continue;
			}
			$pattern .= isset( $map[ $ch ] ) ? $map[ $ch ] : $ch;
		}

		return '' !== $pattern ? $pattern : 'dd/MM/yyyy hh:mm:ss am/pm';
	}

	/**
	 * Create spreadsheet.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $title Title.
	 * @param mixed $sheet_name Worksheet name.
	 * @return mixed Result of create spreadsheet.
	 */
	public static function create_spreadsheet( $account_id, $title, $sheet_name = 'Submissions' ) {
		$body = array(
			'properties' => array(
				'title' => sanitize_text_field( $title ),
			),
			'sheets'     => array(
				array(
					'properties' => array(
						'title'          => sanitize_text_field( '' !== $sheet_name ? $sheet_name : 'Submissions' ),
						'gridProperties' => array(
							'frozenRowCount' => 1,
						),
					),
				),
			),
		);

		$result = self::request( $account_id, self::SHEETS_BASE, 'POST', $body );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return array(
			'id'    => isset( $result['spreadsheetId'] ) ? $result['spreadsheetId'] : '',
			'title' => isset( $result['properties']['title'] ) ? $result['properties']['title'] : $title,
			'url'   => isset( $result['spreadsheetUrl'] ) ? $result['spreadsheetUrl'] : '',
		);
	}

	/**
	 * Append row.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $row_values Row values.
	 * @param mixed $value_input_option Value input option.
	 * @return mixed Result of append row.
	 */
	public static function append_row( $account_id, $spreadsheet_id, $sheet_name, $row_values, $value_input_option = 'USER_ENTERED' ) {
		$valid = self::validate_spreadsheet_id( $spreadsheet_id );
		if ( is_wp_error( $valid ) ) {
			return $valid;
		}
		$range = self::format_a1_range( $sheet_name, 'A:A' );
		$url   = add_query_arg(
			array(
				'valueInputOption' => $value_input_option,
				'insertDataOption' => 'OVERWRITE',
			),
			self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . '/values/' . rawurlencode( $range ) . ':append'
		);

		$result = self::request(
			$account_id,
			$url,
			'POST',
			array(
				'range'          => $range,
				'majorDimension' => 'ROWS',
				'values'         => array( array_values( $row_values ) ),
			)
		);

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$updated_range = isset( $result['updates']['updatedRange'] ) ? $result['updates']['updatedRange'] : '';

		return array(
			'updated_range' => $updated_range,
			'row_number'    => self::extract_row_number_from_range( $updated_range ),
		);
	}

	/**
	 * Update row.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $row_number Row number.
	 * @param mixed $row_values Row values.
	 * @param mixed $value_input_option Value input option.
	 * @return mixed Result of update row.
	 */
	public static function update_row( $account_id, $spreadsheet_id, $sheet_name, $row_number, $row_values, $value_input_option = 'USER_ENTERED' ) {
		$valid = self::validate_spreadsheet_id( $spreadsheet_id );
		if ( is_wp_error( $valid ) ) {
			return $valid;
		}
		$row_num = max( 1, absint( $row_number ) );
		$range   = self::format_a1_range( $sheet_name, 'A' . $row_num );
		$url     = add_query_arg(
			array( 'valueInputOption' => $value_input_option ),
			self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . '/values/' . rawurlencode( $range )
		);

		$result = self::request(
			$account_id,
			$url,
			'PUT',
			array(
				'range'          => $range,
				'majorDimension' => 'ROWS',
				'values'         => array( array_values( $row_values ) ),
			)
		);

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return array(
			'updated_range' => isset( $result['updatedRange'] ) ? $result['updatedRange'] : $range,
			'row_number'    => $row_num,
		);
	}

	/**
	 * Find row by column value.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $spreadsheet_id Google spreadsheet ID.
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $column_index Column index.
	 * @param mixed $target_value Target value.
	 * @return mixed Result of find row by column value.
	 */
	public static function find_row_by_column_value( $account_id, $spreadsheet_id, $sheet_name, $column_index, $target_value ) {
		$valid = self::validate_spreadsheet_id( $spreadsheet_id );
		if ( is_wp_error( $valid ) ) {
			return $valid;
		}
		$col_letter = self::index_to_column_letter( $column_index );
		$range      = self::format_a1_range( $sheet_name, $col_letter . ':' . $col_letter );
		$url        = self::SHEETS_BASE . '/' . rawurlencode( $spreadsheet_id ) . '/values/' . rawurlencode( $range );

		$result = self::request( $account_id, $url );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$values     = isset( $result['values'] ) && is_array( $result['values'] ) ? $result['values'] : array();
		$needle     = trim( (string) $target_value );
		$needle_num = preg_match( '/^\d+$/', $needle ) ? ltrim( $needle, '0' ) : null;

		foreach ( $values as $row_idx => $cell ) {
			if ( 0 === $row_idx ) {
				continue;
			}
			$cell_val = isset( $cell[0] ) ? trim( (string) $cell[0] ) : '';
			if ( $cell_val === $needle ) {
				return (int) $row_idx + 1;
			}
			if ( null !== $needle_num && '' !== $needle_num && preg_match( '/^\d+$/', $cell_val ) && ltrim( $cell_val, '0' ) === $needle_num ) {
				return (int) $row_idx + 1;
			}
		}

		return false;
	}

	/**
	 * Format a1 range.
	 *
	 * @param mixed $sheet_name Worksheet name.
	 * @param mixed $cells Cells.
	 * @return mixed Result of format a1 range.
	 */
	public static function format_a1_range( $sheet_name, $cells ) {
		$escaped = str_replace( "'", "''", $sheet_name );
		return "'{$escaped}'!{$cells}";
	}

	/**
	 * Index to column letter.
	 *
	 * @param mixed $index Index.
	 * @return mixed Result of index to column letter.
	 */
	public static function index_to_column_letter( $index ) {
		$index  = max( 0, (int) $index );
		$letter = '';
		while ( $index >= 0 ) {
			$letter = chr( ( $index % 26 ) + 65 ) . $letter;
			$index  = intval( $index / 26 ) - 1;
		}
		return $letter;
	}

	/**
	 * Extract row number from range.
	 *
	 * @param mixed $range Range.
	 * @return mixed Result of extract row number from range.
	 */
	private static function extract_row_number_from_range( $range ) {
		if ( preg_match( '/![A-Z]+(\d+)/', (string) $range, $matches ) ) {
			return absint( $matches[1] );
		}
		return 0;
	}
}
