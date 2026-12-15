<?php
/**
 * Cryptographic helper for encrypting OAuth tokens and secrets at rest.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Crypto
 */
class F2S_Crypto {

	/**
	 * Cipher algorithm.
	 */
	const CIPHER = 'aes-256-cbc';

	/**
	 * Encrypt a plaintext string.
	 *
	 * @param string $plaintext Value to encrypt.
	 * @return string
	 */
	public static function encrypt( $plaintext ) {
		if ( '' === $plaintext || null === $plaintext ) {
			return '';
		}

		if ( ! function_exists( 'openssl_encrypt' ) ) {
			return '';
		}

		$key       = self::get_key();
		$iv_length = openssl_cipher_iv_length( self::CIPHER );
		$iv        = function_exists( 'random_bytes' ) ? random_bytes( $iv_length ) : openssl_random_pseudo_bytes( $iv_length );
		$encrypted = openssl_encrypt( (string) $plaintext, self::CIPHER, $key, OPENSSL_RAW_DATA, $iv );

		if ( false === $encrypted ) {
			return '';
		}

		$hmac = hash_hmac( 'sha256', $iv . $encrypted, $key, true );

		return 'enc:' . base64_encode( $iv . $hmac . $encrypted ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
	}

	/**
	 * Decrypt a previously encrypted string.
	 *
	 * @param string $ciphertext Encrypted payload.
	 * @return string
	 */
	public static function decrypt( $ciphertext ) {
		if ( '' === $ciphertext || null === $ciphertext ) {
			return '';
		}

		if ( 0 === strpos( $ciphertext, 'b64:' ) ) {
			return (string) base64_decode( substr( $ciphertext, 4 ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		}

		if ( 0 !== strpos( $ciphertext, 'enc:' ) ) {
			return (string) $ciphertext;
		}
		if ( ! function_exists( 'openssl_decrypt' ) ) {
			return '';
		}

		$raw = base64_decode( substr( $ciphertext, 4 ), true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		if ( false === $raw ) {
			return '';
		}

		$key       = self::get_key();
		$iv_length = openssl_cipher_iv_length( self::CIPHER );
		$hmac_len  = 32;

		if ( strlen( $raw ) <= ( $iv_length + $hmac_len ) ) {
			return '';
		}

		$iv        = substr( $raw, 0, $iv_length );
		$hmac      = substr( $raw, $iv_length, $hmac_len );
		$encrypted = substr( $raw, $iv_length + $hmac_len );

		$calc_hmac = hash_hmac( 'sha256', $iv . $encrypted, $key, true );
		if ( ! hash_equals( $hmac, $calc_hmac ) ) {
			return '';
		}

		$decrypted = openssl_decrypt( $encrypted, self::CIPHER, $key, OPENSSL_RAW_DATA, $iv );

		return false === $decrypted ? '' : $decrypted;
	}

	/**
	 * Derive a 256-bit key from WordPress salts.
	 *
	 * @return string
	 */
	private static function get_key() {
		$material  = defined( 'AUTH_KEY' ) ? AUTH_KEY : '';
		$material .= defined( 'SECURE_AUTH_KEY' ) ? SECURE_AUTH_KEY : '';
		$material .= defined( 'LOGGED_IN_KEY' ) ? LOGGED_IN_KEY : '';
		if ( '' === $material && function_exists( 'wp_salt' ) ) {
			$material = wp_salt( 'auth' ) . wp_salt( 'secure_auth' );
		}
		return hash( 'sha256', 'form2sheet_' . $material, true );
	}
}
