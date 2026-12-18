<?php
/**
 * Google OAuth 2.0 authentication, multi-credential support, and token lifecycle management.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Google_OAuth
 */
class F2S_Google_OAuth {

	const AUTH_ENDPOINT     = 'https://accounts.google.com/o/oauth2/v2/auth';
	const TOKEN_ENDPOINT    = 'https://oauth2.googleapis.com/token';
	const REVOKE_ENDPOINT   = 'https://oauth2.googleapis.com/revoke';
	const USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v2/userinfo';

	/**
	 * Get scopes.
	 *
	 * @return mixed Result of get scopes.
	 */
	public static function get_scopes() {
		return array(
			'https://www.googleapis.com/auth/spreadsheets',
			'https://www.googleapis.com/auth/drive.metadata.readonly',
			'https://www.googleapis.com/auth/userinfo.email',
			'https://www.googleapis.com/auth/userinfo.profile',
		);
	}

	/**
	 * Get all saved Google OAuth 2.0 credentials (auto-migrating legacy single config).
	 *
	 * @return array[]
	 */
	public static function get_credentials() {
		$apps = get_option( 'f2s_oauth_apps', null );

		if ( null === $apps || ! is_array( $apps ) ) {
			$apps   = array();
			$legacy = get_option( 'f2s_oauth_settings', array() );
			if ( ! empty( $legacy['client_id'] ) ) {
				$raw_sec = isset( $legacy['client_secret'] ) ? (string) $legacy['client_secret'] : '';
				if ( '' !== $raw_sec && 0 !== strpos( $raw_sec, 'enc:' ) ) {
					$raw_sec = F2S_Crypto::encrypt( $raw_sec );
				}
				$apps['default'] = array(
					'id'            => 'default',
					'label'         => __( 'Default Google Cloud App', 'form2sheet' ),
					'client_id'     => sanitize_text_field( trim( (string) $legacy['client_id'] ) ),
					'client_secret' => $raw_sec,
					'created_at'    => current_time( 'mysql', true ),
				);
				update_option( 'f2s_oauth_apps', $apps, false );
			}
		}

		$out = array();
		foreach ( $apps as $id => $app ) {
			$cid     = isset( $app['client_id'] ) ? trim( (string) $app['client_id'] ) : '';
			$csecret = isset( $app['client_secret'] ) ? F2S_Crypto::decrypt( (string) $app['client_secret'] ) : '';
			$out[]   = array(
				'id'            => sanitize_key( $id ),
				'label'         => ! empty( $app['label'] ) ? (string) $app['label'] : __( 'Google Cloud App', 'form2sheet' ),
				'client_id'     => $cid,
				'client_secret' => $csecret,
				'is_configured' => ( '' !== $cid && '' !== $csecret ),
			);
		}

		return $out;
	}

	/**
	 * Get a specific credential by ID, or fall back to the first configured credential.
	 *
	 * @param string $credential_id Credential ID.
	 * @return array
	 */
	public static function get_credential_by_id( $credential_id = '' ) {
		$creds         = self::get_credentials();
		$credential_id = sanitize_key( $credential_id );

		if ( '' !== $credential_id ) {
			foreach ( $creds as $cred ) {
				if ( $cred['id'] === $credential_id ) {
					$cred['redirect_uri'] = self::get_redirect_uri();
					return $cred;
				}
			}
		}

		foreach ( $creds as $cred ) {
			if ( ! empty( $cred['is_configured'] ) ) {
				$cred['redirect_uri'] = self::get_redirect_uri();
				return $cred;
			}
		}

		return array(
			'id'            => '',
			'label'         => '',
			'client_id'     => '',
			'client_secret' => '',
			'js_origin'     => self::get_js_origin(),
			'redirect_uri'  => self::get_redirect_uri(),
			'is_configured' => false,
		);
	}

	/**
	 * Save (add or update) a Google OAuth 2.0 credential.
	 *
	 * @param string $id            Optional existing credential ID.
	 * @param string $label         Friendly label.
	 * @param string $client_id     Google Client ID.
	 * @param string $client_secret Google Client Secret.
	 * @return string Saved credential ID.
	 */
	public static function save_credential( $id, $label, $client_id, $client_secret ) {
		$apps = get_option( 'f2s_oauth_apps', array() );
		if ( ! is_array( $apps ) ) {
			$apps = array();
		}

		$cred_id = sanitize_key( $id );
		if ( '' === $cred_id ) {
			$cred_id = 'cred_' . strtolower( wp_generate_password( 8, false, false ) );
		}

		$existing = isset( $apps[ $cred_id ] ) ? $apps[ $cred_id ] : array();
		$secret   = trim( (string) $client_secret );

		if ( '' === $secret || 0 === strpos( $secret, '••••' ) ) {
			$encrypted_secret = isset( $existing['client_secret'] ) ? $existing['client_secret'] : '';
		} else {
			$encrypted_secret = F2S_Crypto::encrypt( $secret );
		}

		$clean_label = sanitize_text_field( trim( (string) $label ) );
		if ( '' === $clean_label ) {
			$clean_label = sprintf(
				/* translators: %d: Credential number */
				__( 'Google Cloud App #%d', 'form2sheet' ),
				count( $apps ) + 1
			);
		}

		$apps[ $cred_id ] = array(
			'id'            => $cred_id,
			'label'         => $clean_label,
			'client_id'     => sanitize_text_field( trim( (string) $client_id ) ),
			'client_secret' => $encrypted_secret,
			'created_at'    => isset( $existing['created_at'] ) ? $existing['created_at'] : current_time( 'mysql', true ),
		);

		update_option( 'f2s_oauth_apps', $apps, false );

		// Keep legacy option synced with first credential (non-autoloaded).
		$first = reset( $apps );
		if ( is_array( $first ) ) {
			update_option(
				'f2s_oauth_settings',
				array(
					'client_id'     => $first['client_id'],
					'client_secret' => $first['client_secret'],
				),
				false
			);
		}

		return $cred_id;
	}

	/**
	 * Delete a saved OAuth credential.
	 *
	 * @param string $id Credential ID.
	 * @return bool
	 */
	public static function delete_credential( $id ) {
		$apps = get_option( 'f2s_oauth_apps', array() );
		$id   = sanitize_key( $id );
		if ( ! is_array( $apps ) || ! isset( $apps[ $id ] ) ) {
			return false;
		}
		unset( $apps[ $id ] );
		update_option( 'f2s_oauth_apps', $apps, false );
		if ( empty( $apps ) ) {
			delete_option( 'f2s_oauth_settings' );
		} else {
			$first = reset( $apps );
			update_option(
				'f2s_oauth_settings',
				array(
					'client_id'     => isset( $first['client_id'] ) ? $first['client_id'] : '',
					'client_secret' => isset( $first['client_secret'] ) ? $first['client_secret'] : '',
				),
				false
			);
		}
		return true;
	}

	/**
	 * Backwards-compatible helper returning the primary credential config.
	 *
	 * @return array
	 */
	public static function get_client_config() {
		return self::get_credential_by_id();
	}

	/**
	 * Get js origin.
	 *
	 * @return mixed Result of get js origin.
	 */
	public static function get_js_origin() {
		$parsed = wp_parse_url( site_url() );
		$scheme = ! empty( $parsed['scheme'] ) ? $parsed['scheme'] : 'https';
		$host   = ! empty( $parsed['host'] ) ? $parsed['host'] : '';
		$port   = ! empty( $parsed['port'] ) ? ':' . (int) $parsed['port'] : '';
		return $host ? $scheme . '://' . $host . $port : untrailingslashit( site_url() );
	}

	/**
	 * Get redirect uri.
	 *
	 * @return mixed Result of get redirect uri.
	 */
	public static function get_redirect_uri() {
		return admin_url( 'admin.php?page=form2sheet&f2s_oauth_callback=1' );
	}

	/**
	 * Build Google OAuth 2.0 authorization URL for a specific credential.
	 *
	 * @param string $credential_id Credential ID.
	 * @return string|WP_Error
	 */
	public static function get_authorization_url( $credential_id = '' ) {
		$config = self::get_credential_by_id( $credential_id );
		if ( empty( $config['is_configured'] ) ) {
			return new WP_Error(
				'f2s_oauth_unconfigured',
				__( 'Please save a Google Client ID and Client Secret before connecting an account.', 'form2sheet' )
			);
		}

		$state_token = wp_generate_password( 32, false, false );
		set_transient(
			'f2s_oauth_state_' . get_current_user_id(),
			array(
				'token'         => $state_token,
				'credential_id' => $config['id'],
			),
			15 * MINUTE_IN_SECONDS
		);

		$params = array(
			'client_id'              => $config['client_id'],
			'redirect_uri'           => $config['redirect_uri'],
			'response_type'          => 'code',
			'scope'                  => implode( ' ', self::get_scopes() ),
			'access_type'            => 'offline',
			'prompt'                 => 'consent select_account',
			'include_granted_scopes' => 'true',
			'state'                  => $state_token,
		);

		return self::AUTH_ENDPOINT . '?' . http_build_query( $params, '', '&', PHP_QUERY_RFC3986 );
	}

	/**
	 * Handle callback.
	 *
	 * @param mixed $code Code.
	 * @param mixed $state State.
	 * @return mixed Result of handle callback.
	 */
	public static function handle_callback( $code, $state ) {
		$user_id = get_current_user_id();
		$stored  = get_transient( 'f2s_oauth_state_' . $user_id );
		delete_transient( 'f2s_oauth_state_' . $user_id );

		$expected_state = is_array( $stored ) && isset( $stored['token'] ) ? $stored['token'] : (string) $stored;
		$credential_id  = is_array( $stored ) && isset( $stored['credential_id'] ) ? sanitize_key( $stored['credential_id'] ) : '';

		if ( empty( $expected_state ) || ! hash_equals( (string) $expected_state, (string) $state ) ) {
			return new WP_Error( 'f2s_invalid_state', __( 'Invalid or expired OAuth security state. Please try connecting again.', 'form2sheet' ) );
		}

		$config = self::get_credential_by_id( $credential_id );
		if ( empty( $config['is_configured'] ) ) {
			return new WP_Error( 'f2s_oauth_unconfigured', __( 'OAuth client credentials are not configured.', 'form2sheet' ) );
		}

		$response = wp_remote_post(
			self::TOKEN_ENDPOINT,
			array(
				'timeout' => 20,
				'body'    => array(
					'code'          => sanitize_text_field( $code ),
					'client_id'     => $config['client_id'],
					'client_secret' => $config['client_secret'],
					'redirect_uri'  => $config['redirect_uri'],
					'grant_type'    => 'authorization_code',
				),
			)
		);

		if ( is_wp_error( $response ) ) {
			return $response;
		}

		$status = wp_remote_retrieve_response_code( $response );
		$body   = json_decode( wp_remote_retrieve_body( $response ), true );

		if ( 200 !== $status || empty( $body['access_token'] ) ) {
			$err_msg = isset( $body['error_description'] ) ? sanitize_text_field( (string) $body['error_description'] ) : __( 'Google OAuth token exchange failed.', 'form2sheet' );
			return new WP_Error( 'f2s_token_exchange_failed', $err_msg );
		}

		$profile = self::fetch_user_profile( $body['access_token'] );
		if ( is_wp_error( $profile ) ) {
			return $profile;
		}

		return self::upsert_account( $profile, $body, $config['id'] );
	}

	/**
	 * Fetch user profile.
	 *
	 * @param mixed $access_token Access token.
	 * @return mixed Result of fetch user profile.
	 */
	private static function fetch_user_profile( $access_token ) {
		$response = wp_remote_get(
			self::USERINFO_ENDPOINT,
			array(
				'timeout' => 15,
				'headers' => array(
					'Authorization' => 'Bearer ' . $access_token,
				),
			)
		);

		if ( is_wp_error( $response ) ) {
			return $response;
		}

		$status = wp_remote_retrieve_response_code( $response );
		$body   = json_decode( wp_remote_retrieve_body( $response ), true );

		$email = isset( $body['email'] ) ? sanitize_email( (string) $body['email'] ) : '';
		if ( 200 !== $status || ! is_email( $email ) ) {
			return new WP_Error( 'f2s_userinfo_failed', __( 'Could not retrieve Google account profile.', 'form2sheet' ) );
		}

		return array(
			'email'        => $email,
			'display_name' => isset( $body['name'] ) ? sanitize_text_field( (string) $body['name'] ) : $email,
			'avatar_url'   => isset( $body['picture'] ) ? esc_url_raw( (string) $body['picture'] ) : '',
		);
	}

	/**
	 * Insert or update account.
	 *
	 * @param mixed $profile Profile.
	 * @param mixed $tokens Tokens.
	 * @param mixed $credential_id OAuth credential ID.
	 * @return mixed Result of upsert account.
	 */
	private static function upsert_account( $profile, $tokens, $credential_id = '' ) {
		global $wpdb;
		$table = $wpdb->prefix . 'f2s_accounts';

		$expires_in = isset( $tokens['expires_in'] ) ? absint( $tokens['expires_in'] ) : 3600;
		$expires_at = gmdate( 'Y-m-d H:i:s', time() + $expires_in );
		$now        = current_time( 'mysql', true );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$existing = $wpdb->get_row(
			$wpdb->prepare( 'SELECT id, refresh_token FROM %i WHERE email = %s LIMIT 1', $table, $profile['email'] )
		);

		$refresh_token = ! empty( $tokens['refresh_token'] )
			? F2S_Crypto::encrypt( $tokens['refresh_token'] )
			: ( $existing ? $existing->refresh_token : '' );

		$data = array(
			'credential_id'    => sanitize_key( $credential_id ),
			'email'            => $profile['email'],
			'display_name'     => $profile['display_name'],
			'avatar_url'       => $profile['avatar_url'],
			'access_token'     => F2S_Crypto::encrypt( $tokens['access_token'] ),
			'refresh_token'    => $refresh_token,
			'token_expires_at' => $expires_at,
			'scope'            => isset( $tokens['scope'] ) ? sanitize_text_field( $tokens['scope'] ) : implode( ' ', self::get_scopes() ),
			'status'           => 'connected',
			'last_error'       => '',
			'updated_at'       => $now,
		);

		if ( $existing ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$wpdb->update( $table, $data, array( 'id' => $existing->id ) );
			return (int) $existing->id;
		}

		$data['created_at'] = $now;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
		$wpdb->insert( $table, $data );

		return (int) $wpdb->insert_id;
	}

	/**
	 * Get valid access token.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $force_refresh Force refresh.
	 * @return mixed Result of get valid access token.
	 */
	public static function get_valid_access_token( $account_id, $force_refresh = false ) {
		global $wpdb;
		$table = $wpdb->prefix . 'f2s_accounts';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$account = $wpdb->get_row(
			$wpdb->prepare( 'SELECT * FROM %i WHERE id = %d LIMIT 1', $table, absint( $account_id ) )
		);

		if ( ! $account ) {
			return new WP_Error( 'f2s_account_not_found', __( 'Connected Google account not found.', 'form2sheet' ) );
		}

		$access_token = F2S_Crypto::decrypt( $account->access_token );
		$expires_ts   = $account->token_expires_at ? strtotime( $account->token_expires_at . ' UTC' ) : 0;

		if ( ! $force_refresh && '' !== $access_token && $expires_ts > ( time() + 300 ) ) {
			return $access_token;
		}

		$refresh_token = F2S_Crypto::decrypt( $account->refresh_token );
		if ( '' === $refresh_token ) {
			self::mark_account_error( $account_id, __( 'Refresh token missing. Please reconnect your Google account.', 'form2sheet' ) );
			return new WP_Error( 'f2s_missing_refresh_token', __( 'Refresh token missing. Please reconnect your Google account.', 'form2sheet' ) );
		}

		$lock_key = 'f2s_refresh_lock_' . absint( $account_id );
		if ( get_transient( $lock_key ) ) {
			usleep( 400000 );
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
			$reloaded = $wpdb->get_row( $wpdb->prepare( 'SELECT access_token, token_expires_at FROM %i WHERE id = %d LIMIT 1', $table, absint( $account_id ) ) );
			if ( $reloaded ) {
				$token        = F2S_Crypto::decrypt( $reloaded->access_token );
				$reloaded_exp = $reloaded->token_expires_at ? strtotime( $reloaded->token_expires_at . ' UTC' ) : 0;
				if ( '' !== $token && $reloaded_exp > ( time() + 60 ) ) {
					return $token;
				}
			}
		}

		$cred_id = isset( $account->credential_id ) ? (string) $account->credential_id : '';
		set_transient( $lock_key, 1, 15 );
		$result = self::refresh_access_token( $account_id, $refresh_token, $cred_id );
		delete_transient( $lock_key );

		return $result;
	}

	/**
	 * Refresh access token.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $refresh_token Refresh token.
	 * @param mixed $credential_id OAuth credential ID.
	 * @return mixed Result of refresh access token.
	 */
	private static function refresh_access_token( $account_id, $refresh_token, $credential_id = '' ) {
		global $wpdb;
		$table  = $wpdb->prefix . 'f2s_accounts';
		$config = self::get_credential_by_id( $credential_id );

		if ( empty( $config['is_configured'] ) ) {
			return new WP_Error( 'f2s_oauth_unconfigured', __( 'OAuth client credentials are not configured.', 'form2sheet' ) );
		}

		$response = wp_remote_post(
			self::TOKEN_ENDPOINT,
			array(
				'timeout' => 20,
				'body'    => array(
					'client_id'     => $config['client_id'],
					'client_secret' => $config['client_secret'],
					'refresh_token' => $refresh_token,
					'grant_type'    => 'refresh_token',
				),
			)
		);

		if ( is_wp_error( $response ) ) {
			self::mark_account_error( $account_id, $response->get_error_message() );
			return $response;
		}

		$status = wp_remote_retrieve_response_code( $response );
		$body   = json_decode( wp_remote_retrieve_body( $response ), true );

		if ( 200 !== $status || empty( $body['access_token'] ) ) {
			$err_msg = isset( $body['error_description'] ) ? $body['error_description'] : __( 'Failed to refresh Google access token.', 'form2sheet' );
			self::mark_account_error( $account_id, $err_msg );
			return new WP_Error( 'f2s_refresh_failed', $err_msg );
		}

		$expires_in = isset( $body['expires_in'] ) ? absint( $body['expires_in'] ) : 3600;
		$expires_at = gmdate( 'Y-m-d H:i:s', time() + $expires_in );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$wpdb->update(
			$table,
			array(
				'access_token'     => F2S_Crypto::encrypt( $body['access_token'] ),
				'token_expires_at' => $expires_at,
				'status'           => 'connected',
				'last_error'       => '',
				'updated_at'       => current_time( 'mysql', true ),
			),
			array( 'id' => absint( $account_id ) )
		);

		return $body['access_token'];
	}

	/**
	 * Mark account error.
	 *
	 * @param mixed $account_id Google account ID.
	 * @param mixed $message Message to store.
	 * @return mixed Result of mark account error.
	 */
	public static function mark_account_error( $account_id, $message ) {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$wpdb->update(
			$wpdb->prefix . 'f2s_accounts',
			array(
				'status'     => 'error',
				'last_error' => sanitize_text_field( $message ),
				'updated_at' => current_time( 'mysql', true ),
			),
			array( 'id' => absint( $account_id ) )
		);
	}

	/**
	 * Get accounts.
	 *
	 * @return mixed Result of get accounts.
	 */
	public static function get_accounts() {
		global $wpdb;
		$table = $wpdb->prefix . 'f2s_accounts';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT id, credential_id, email, display_name, avatar_url, token_expires_at, scope, status, last_error, created_at, updated_at FROM %i ORDER BY id DESC', $table ), ARRAY_A );
		if ( ! is_array( $rows ) ) {
			return array();
		}

		$creds    = self::get_credentials();
		$cred_map = array();
		foreach ( $creds as $c ) {
			$cred_map[ $c['id'] ] = $c['label'];
		}

		foreach ( $rows as &$row ) {
			$cid                     = isset( $row['credential_id'] ) ? (string) $row['credential_id'] : '';
			$row['credential_label'] = isset( $cred_map[ $cid ] ) ? $cred_map[ $cid ] : ( ! empty( $creds[0]['label'] ) ? $creds[0]['label'] : '' );
		}

		return $rows;
	}

	/**
	 * Disconnect account.
	 *
	 * @param mixed $account_id Google account ID.
	 * @return mixed Result of disconnect account.
	 */
	public static function disconnect_account( $account_id ) {
		global $wpdb;
		$table = $wpdb->prefix . 'f2s_accounts';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$account = $wpdb->get_row( $wpdb->prepare( 'SELECT access_token FROM %i WHERE id = %d LIMIT 1', $table, absint( $account_id ) ) );
		if ( $account ) {
			$token = F2S_Crypto::decrypt( $account->access_token );
			if ( '' !== $token ) {
				wp_remote_post(
					self::REVOKE_ENDPOINT,
					array(
						'timeout' => 10,
						'body'    => array( 'token' => $token ),
					)
				);
			}
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		return (bool) $wpdb->delete( $table, array( 'id' => absint( $account_id ) ), array( '%d' ) );
	}
}
