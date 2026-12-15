<?php
/**
 * Form Source Adapter Interface.
 *
 * Every supported WordPress form plugin module implements this interface so
 * Form2Sheet only loads and runs the modules the user has installed and enabled.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Interface F2S_Source_Interface
 */
interface F2S_Source_Interface {

	/**
	 * Unique module slug (e.g. 'gravityforms', 'fluentform').
	 *
	 * @return string
	 */
	public function get_slug();

	/**
	 * Human-readable plugin name.
	 *
	 * @return string
	 */
	public function get_label();

	/**
	 * Short description for the Modules selector UI.
	 *
	 * @return string
	 */
	public function get_description();

	/**
	 * Whether the underlying WordPress form plugin is installed and active.
	 *
	 * @return bool
	 */
	public function is_plugin_active();

	/**
	 * Register runtime hooks (submission listeners & admin UI hooks) when enabled.
	 */
	public function init();

	/**
	 * List available forms from this plugin.
	 *
	 * @return array[] Array of ['id', 'title', 'entry_count', 'field_count', 'source'].
	 */
	public function get_forms();

	/**
	 * Get form metadata map keyed by form ID.
	 *
	 * @return array
	 */
	public function get_form_meta_map();

	/**
	 * Get a single form object/array by ID.
	 *
	 * @param int $form_id Form ID.
	 * @return mixed|null
	 */
	public function get_form( $form_id );

	/**
	 * Get mappable fields and meta keys for a form.
	 *
	 * @param int $form_id Form ID.
	 * @return array[]
	 */
	public function get_form_fields( $form_id );

	/**
	 * Count active entries for a form.
	 *
	 * @param int $form_id Form ID.
	 * @return int
	 */
	public function count_entries( $form_id );

	/**
	 * Fetch paginated entries for manual backfill.
	 *
	 * @param int $form_id Form ID.
	 * @param int $offset  Offset.
	 * @param int $limit   Page size.
	 * @return array
	 */
	public function get_entries( $form_id, $offset = 0, $limit = 20 );

	/**
	 * Fetch a single entry by ID.
	 *
	 * @param int $entry_id Entry ID.
	 * @return array|null
	 */
	public function get_entry( $entry_id );

	/**
	 * Extract a formatted cell value from an entry for a given field/meta key.
	 *
	 * @param string $key         Field key or meta key.
	 * @param mixed  $form        Form data.
	 * @param array  $entry       Entry data.
	 * @param string $date_format PHP date/time format.
	 * @return string
	 */
	public function extract_entry_value( $key, $form, $entry, $date_format = 'd/m/Y h:i:s A' );

	/**
	 * Resolve custom/merge-tag template string against an entry.
	 *
	 * @param string $template    Template string.
	 * @param mixed  $form        Form data.
	 * @param array  $entry       Entry data.
	 * @param string $date_format PHP date/time format.
	 * @return string
	 */
	public function resolve_custom_value( $template, $form, $entry, $date_format = 'd/m/Y h:i:s A' );

	/**
	 * Evaluate feed conditional logic against an entry.
	 *
	 * @param array $feed  Feed record.
	 * @param mixed $form  Form data.
	 * @param array $entry Entry data.
	 * @return bool
	 */
	public function evaluate_conditional_logic( $feed, $form, $entry );

	/**
	 * Optionally add an entry note (if supported by the form plugin).
	 *
	 * @param int    $entry_id Entry ID.
	 * @param string $note     Note message.
	 */
	public function add_entry_note( $entry_id, $note );
}
