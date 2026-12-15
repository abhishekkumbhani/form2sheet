<?php
/**
 * Modular Form Source Registry & Conditional Loader.
 *
 * Only boots form plugin modules that are both installed/active AND enabled by the user.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Module_Manager
 */
class F2S_Module_Manager {

	/**
	 * Singleton instance.
	 *
	 * @var F2S_Module_Manager|null
	 */
	private static $instance = null;

	/**
	 * Registered module definitions.
	 *
	 * @var array
	 */
	private $registry = array();

	/**
	 * Instantiated module adapters (keyed by slug).
	 *
	 * @var F2S_Source_Interface[]
	 */
	private $instances = array();

	/**
	 * Whether enabled modules have been booted.
	 *
	 * @var bool
	 */
	private $booted = false;

	/**
	 * Get singleton instance.
	 *
	 * @return F2S_Module_Manager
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
		$this->registry = array(
			'gravityforms' => array(
				'slug'      => 'gravityforms',
				'label'     => 'Gravity Forms',
				'class'     => 'F2S_Source_Gravity_Forms',
				'file'      => F2S_PLUGIN_DIR . 'includes/modules/class-f2s-source-gravity-forms.php',
				'available' => true,
			),
			'fluentform'   => array(
				'slug'      => 'fluentform',
				'label'     => 'Fluent Forms',
				'class'     => 'F2S_Source_Fluent_Forms',
				'file'      => F2S_PLUGIN_DIR . 'includes/modules/class-f2s-source-fluent-forms.php',
				'available' => true,
			),
			'cf7'             => array(
				'slug'      => 'cf7',
				'label'     => 'Contact Form 7',
				'class'     => 'F2S_Source_CF7',
				'file'      => F2S_PLUGIN_DIR . 'includes/modules/class-f2s-source-cf7.php',
				'available' => true,
			),
			'wpforms'         => array(
				'slug'      => 'wpforms',
				'label'     => 'WPForms',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'ninjaforms'      => array(
				'slug'      => 'ninjaforms',
				'label'     => 'Ninja Forms',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'formidable'      => array(
				'slug'      => 'formidable',
				'label'     => 'Formidable Forms',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'forminator'      => array(
				'slug'      => 'forminator',
				'label'     => 'Forminator',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'elementor_forms' => array(
				'slug'      => 'elementor_forms',
				'label'     => 'Elementor Forms',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'wsform'          => array(
				'slug'      => 'wsform',
				'label'     => 'WS Form',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'everestforms'    => array(
				'slug'      => 'everestforms',
				'label'     => 'Everest Forms',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'jetformbuilder'  => array(
				'slug'      => 'jetformbuilder',
				'label'     => 'JetFormBuilder',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
			'metform'         => array(
				'slug'      => 'metform',
				'label'     => 'MetForm',
				'class'     => '',
				'file'      => '',
				'available' => false,
				'status'    => 'coming',
			),
		);
	}

	/**
	 * Get translated module label and description on demand (after init).
	 *
	 * @param string $slug Module slug.
	 * @return array
	 */
	private function get_module_texts( $slug ) {
		$map = array(
			'gravityforms'    => array(
				'label'       => __( 'Gravity Forms', 'form2sheet' ),
				'description' => __( 'Real-time sync, entry status column, forms list badge, single-entry meta box, and conditional logic.', 'form2sheet' ),
			),
			'fluentform'      => array(
				'label'       => __( 'Fluent Forms', 'form2sheet' ),
				'description' => __( 'Real-time submission sync, compound fields, file uploads, conditional logic, and batch backfill.', 'form2sheet' ),
			),
			'cf7'             => array(
				'label'       => __( 'Contact Form 7', 'form2sheet' ),
				'description' => __( 'Real-time shortcode field sync, pipes & special mail tags, file uploads, conditional logic, and Forms list badge.', 'form2sheet' ),
			),
			'wpforms'         => array(
				'label'       => __( 'WPForms', 'form2sheet' ),
				'description' => __( 'Coming soon: sync WPForms Lite & Pro entries directly to Google Sheets.', 'form2sheet' ),
			),
			'ninjaforms'      => array(
				'label'       => __( 'Ninja Forms', 'form2sheet' ),
				'description' => __( 'Coming soon: automatic Ninja Forms submission sync and field mapping.', 'form2sheet' ),
			),
			'formidable'      => array(
				'label'       => __( 'Formidable Forms', 'form2sheet' ),
				'description' => __( 'Coming soon: real-time Formidable Forms entry sync and lookup mapping.', 'form2sheet' ),
			),
			'forminator'      => array(
				'label'       => __( 'Forminator', 'form2sheet' ),
				'description' => __( 'Coming soon: sync Forminator forms, polls, and quizzes to Google Sheets.', 'form2sheet' ),
			),
			'elementor_forms' => array(
				'label'       => __( 'Elementor Forms', 'form2sheet' ),
				'description' => __( 'Coming soon: native Elementor Pro Form widget action for Google Sheets.', 'form2sheet' ),
			),
			'wsform'          => array(
				'label'       => __( 'WS Form', 'form2sheet' ),
				'description' => __( 'Coming soon: developer-friendly WS Form submissions to Google Sheets.', 'form2sheet' ),
			),
			'everestforms'    => array(
				'label'       => __( 'Everest Forms', 'form2sheet' ),
				'description' => __( 'Coming soon: drag-and-drop Everest Forms entries synced to Google Sheets.', 'form2sheet' ),
			),
			'jetformbuilder'  => array(
				'label'       => __( 'JetFormBuilder', 'form2sheet' ),
				'description' => __( 'Coming soon: Gutenberg JetFormBuilder post-submit Google Sheets action.', 'form2sheet' ),
			),
			'metform'         => array(
				'label'       => __( 'MetForm', 'form2sheet' ),
				'description' => __( 'Coming soon: Elementor MetForm lead capture sync to Google Sheets.', 'form2sheet' ),
			),
		);

		return isset( $map[ $slug ] ) ? $map[ $slug ] : array(
			'label'       => ucfirst( $slug ),
			'description' => '',
		);
	}

	/**
	 * Get all module definitions with live installation & enabled states.
	 *
	 * @return array[]
	 */
	public function get_modules_overview() {
		$enabled = $this->get_enabled_slugs();
		$out     = array();

		foreach ( $this->registry as $slug => $meta ) {
			$installed  = $this->is_target_plugin_active( $slug );
			$form_count = 0;
			$texts      = $this->get_module_texts( $slug );

			if ( $installed && ! empty( $meta['available'] ) ) {
				$adapter = $this->get_adapter( $slug );
				if ( $adapter ) {
					$form_count = count( $adapter->get_forms() );
				}
			}

			$out[] = array(
				'slug'         => $slug,
				'label'        => $texts['label'],
				'description'  => $texts['description'],
				'available'    => ! empty( $meta['available'] ),
				'status_badge' => ( isset( $meta['status'] ) && 'releasing' === $meta['status'] ) ? __( 'Releasing Soon', 'form2sheet' ) : __( 'Coming Soon', 'form2sheet' ),
				'is_releasing' => ( isset( $meta['status'] ) && 'releasing' === $meta['status'] ),
				'installed'    => $installed,
				'enabled'      => $installed && ! empty( $meta['available'] ) && in_array( $slug, $enabled, true ),
				'form_count'   => $form_count,
			);
		}

		return $out;
	}

	/**
	 * Get slugs of supported form plugins currently installed and active.
	 *
	 * @return string[]
	 */
	public function get_installed_modules() {
		$installed = array();
		foreach ( $this->registry as $slug => $meta ) {
			if ( ! empty( $meta['available'] ) && $this->is_target_plugin_active( $slug ) ) {
				$installed[] = $slug;
			}
		}
		return $installed;
	}

	/**
	 * Get user-enabled module slugs.
	 *
	 * @return string[]
	 */
	public function get_enabled_slugs() {
		$saved = get_option( 'f2s_enabled_modules', null );
		if ( ! is_array( $saved ) ) {
			return $this->get_installed_modules();
		}
		return array_values( array_unique( array_map( 'sanitize_key', $saved ) ) );
	}

	/**
	 * Save user-enabled module slugs.
	 *
	 * @param array $slugs Module slugs to enable.
	 * @return string[]
	 */
	public function save_enabled_slugs( $slugs ) {
		$clean = array();
		foreach ( (array) $slugs as $slug ) {
			$slug = sanitize_key( $slug );
			if ( isset( $this->registry[ $slug ] ) && ! empty( $this->registry[ $slug ]['available'] ) ) {
				$clean[] = $slug;
			}
		}
		$clean = array_values( array_unique( $clean ) );
		update_option( 'f2s_enabled_modules', $clean );
		update_option( 'f2s_onboarding_completed', 1 );
		return $clean;
	}

	/**
	 * Boot only modules that are both installed/active and enabled by the user.
	 */
	public function boot_enabled_modules() {
		if ( $this->booted ) {
			return;
		}
		$this->booted = true;

		$enabled = $this->get_enabled_slugs();
		foreach ( $enabled as $slug ) {
			if ( ! isset( $this->registry[ $slug ] ) || empty( $this->registry[ $slug ]['available'] ) ) {
				continue;
			}
			if ( ! $this->is_target_plugin_active( $slug ) ) {
				continue;
			}
			$adapter = $this->get_adapter( $slug );
			if ( $adapter ) {
				$adapter->init();
			}
		}
	}

	/**
	 * Get all active (installed + enabled) module adapters.
	 *
	 * @return F2S_Source_Interface[]
	 */
	public function get_active_adapters() {
		$enabled  = $this->get_enabled_slugs();
		$adapters = array();

		foreach ( $enabled as $slug ) {
			if ( ! isset( $this->registry[ $slug ] ) || empty( $this->registry[ $slug ]['available'] ) ) {
				continue;
			}
			if ( ! $this->is_target_plugin_active( $slug ) ) {
				continue;
			}
			$adapter = $this->get_adapter( $slug );
			if ( $adapter ) {
				$adapters[ $slug ] = $adapter;
			}
		}

		return $adapters;
	}

	/**
	 * Get a specific adapter by slug (loads file lazily).
	 *
	 * @param string $slug Module slug.
	 * @return F2S_Source_Interface|null
	 */
	public function get_adapter( $slug ) {
		$slug = sanitize_key( $slug );
		if ( isset( $this->instances[ $slug ] ) ) {
			return $this->instances[ $slug ];
		}

		if ( empty( $this->registry[ $slug ] ) || empty( $this->registry[ $slug ]['available'] ) ) {
			return null;
		}

		$meta = $this->registry[ $slug ];
		if ( ! file_exists( $meta['file'] ) ) {
			return null;
		}

		require_once $meta['file'];
		$class = $meta['class'];
		if ( ! class_exists( $class ) ) {
			return null;
		}

		$instance = new $class();
		if ( $instance instanceof F2S_Source_Interface ) {
			$this->instances[ $slug ] = $instance;
			return $instance;
		}

		return null;
	}

	/**
	 * Check whether onboarding module selection should be shown.
	 *
	 * @return bool
	 */
	public function needs_onboarding() {
		if ( get_option( 'f2s_onboarding_completed', 0 ) ) {
			return false;
		}
		return count( $this->get_installed_modules() ) > 1;
	}

	/**
	 * Lightweight check if a target form plugin is active without loading adapter files.
	 *
	 * @param string $slug Module slug.
	 * @return bool
	 */
	private function is_target_plugin_active( $slug ) {
		$checks = array(
			'gravityforms'    => class_exists( 'GFForms' ) || $this->is_wp_plugin_active( 'gravityforms/gravityforms.php' ),
			'fluentform'      => defined( 'FLUENTFORM' ) || $this->is_wp_plugin_active( 'fluentform/fluentform.php' ),
			'cf7'             => defined( 'WPCF7_VERSION' ) || $this->is_wp_plugin_active( 'contact-form-7/wp-contact-form-7.php' ),
			'wpforms'         => defined( 'WPFORMS_VERSION' ) || $this->is_wp_plugin_active( 'wpforms-lite/wpforms.php' ) || $this->is_wp_plugin_active( 'wpforms/wpforms.php' ),
			'ninjaforms'      => class_exists( 'Ninja_Forms' ) || $this->is_wp_plugin_active( 'ninja-forms/ninja-forms.php' ),
			'formidable'      => class_exists( 'FrmAppHelper' ) || $this->is_wp_plugin_active( 'formidable/formidable.php' ),
			'forminator'      => defined( 'FORMINATOR_VERSION' ) || $this->is_wp_plugin_active( 'forminator/forminator.php' ),
			'elementor_forms' => defined( 'ELEMENTOR_PRO_VERSION' ) || $this->is_wp_plugin_active( 'elementor-pro/elementor-pro.php' ),
			'wsform'          => defined( 'WS_FORM_VERSION' ) || $this->is_wp_plugin_active( 'ws-form/ws-form.php' ) || $this->is_wp_plugin_active( 'ws-form-pro/ws-form.php' ),
			'everestforms'    => defined( 'EVF_VERSION' ) || $this->is_wp_plugin_active( 'everest-forms/everest-forms.php' ),
			'jetformbuilder'  => defined( 'JET_FORM_BUILDER_VERSION' ) || $this->is_wp_plugin_active( 'jetformbuilder/jet-form-builder.php' ),
			'metform'         => defined( 'METFORM_VERSION' ) || $this->is_wp_plugin_active( 'metform/metform.php' ),
		);
		return ! empty( $checks[ $slug ] );
	}

	/**
	 * Cached active feed counts keyed by source_plugin.
	 *
	 * @var array
	 */
	private static $feed_counts_cache = array();

	/**
	 * Whether the "Google Sheets" status badge column should be shown on form plugin lists.
	 *
	 * @return bool
	 */
	public static function show_forms_list_column() {
		$general = get_option( 'f2s_general_settings', array() );
		if ( isset( $general['show_forms_column'] ) ) {
			return ! empty( $general['show_forms_column'] );
		}
		if ( isset( $general['show_gf_column'] ) ) {
			return ! empty( $general['show_gf_column'] );
		}
		return true;
	}

	/**
	 * Get active feed counts per form ID for a given form plugin.
	 *
	 * @param string $source_plugin Source plugin slug.
	 * @return array<int,int>
	 */
	public static function get_form_feed_counts( $source_plugin ) {
		$source_plugin = sanitize_key( $source_plugin );
		if ( isset( self::$feed_counts_cache[ $source_plugin ] ) ) {
			return self::$feed_counts_cache[ $source_plugin ];
		}

		global $wpdb;
		$feeds_table = $wpdb->prefix . 'f2s_feeds';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$rows   = $wpdb->get_results( $wpdb->prepare( 'SELECT form_id, COUNT(*) as cnt FROM %i WHERE source_plugin = %s AND is_active = 1 GROUP BY form_id', $feeds_table, $source_plugin ), ARRAY_A );
		$counts = array();
		foreach ( (array) $rows as $r ) {
			$counts[ (int) $r['form_id'] ] = (int) $r['cnt'];
		}

		self::$feed_counts_cache[ $source_plugin ] = $counts;
		return $counts;
	}

	/**
	 * Render the shared "Connected" / "Not Connected" badge HTML for any form plugin list.
	 *
	 * @param string $source_plugin Source plugin slug.
	 * @param int    $form_id       Form ID.
	 * @param int    $count         Active feed count.
	 * @return string
	 */
	public static function render_status_badge_html( $source_plugin, $form_id, $count ) {
		$source_plugin = sanitize_key( $source_plugin );
		$form_id       = absint( $form_id );
		$count         = absint( $count );

		if ( $count > 0 ) {
			$url     = admin_url( 'admin.php?page=form2sheet&tab=integrations&source=' . $source_plugin . '&form_id=' . $form_id );
			$tooltip = sprintf(
				/* translators: %d: Number of active integrations */
				__( 'Google Sheet sync is active (%d integration). Click to manage.', 'form2sheet' ),
				$count
			);
			return '<a href="' . esc_url( $url ) . '" title="' . esc_attr( $tooltip ) . '" style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:#ecfdf5;border:1px solid #a7f3d0;color:#047857;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap;line-height:1.4;box-sizing:border-box;vertical-align:middle;">'
				. '<span style="width:5px;height:5px;border-radius:50%;background:#059669;display:inline-block;flex-shrink:0;"></span>'
				. esc_html__( 'Connected', 'form2sheet' )
				. '</a>';
		}

		$url     = admin_url( 'admin.php?page=form2sheet&tab=integrations' );
		$tooltip = __( 'Google Sheet sync not connected for this form. Click to open Integrations.', 'form2sheet' );
		return '<a href="' . esc_url( $url ) . '" title="' . esc_attr( $tooltip ) . '" style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:#f8fafc;border:1px solid #cbd5e1;color:#475569;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap;line-height:1.4;box-sizing:border-box;vertical-align:middle;">'
			. '<span style="width:5px;height:5px;border-radius:50%;background:#94a3b8;display:inline-block;flex-shrink:0;"></span>'
			. esc_html__( 'Not Connected', 'form2sheet' )
			. '</a>';
	}

	/**
	 * Build a reusable badge payload for JS-rendered form tables (Fluent Forms, future Vue/React adapters).
	 *
	 * @param string $source_plugin Source plugin slug.
	 * @param array  $forms         Normalized form rows from adapter::get_forms().
	 * @return array
	 */
	public static function get_forms_list_badge_payload( $source_plugin, $forms ) {
		$source_plugin = sanitize_key( $source_plugin );
		$counts        = self::get_form_feed_counts( $source_plugin );
		$badges_map    = array();

		foreach ( (array) $forms as $f ) {
			$fid                = isset( $f['id'] ) ? absint( $f['id'] ) : 0;
			if ( ! $fid ) {
				continue;
			}
			$cnt                = isset( $counts[ $fid ] ) ? $counts[ $fid ] : 0;
			$badges_map[ $fid ] = self::render_status_badge_html( $source_plugin, $fid, $cnt );
		}

		return array(
			'column_title'  => __( 'Sheet Integration', 'form2sheet' ),
			'badges'        => $badges_map,
			'default_badge' => self::render_status_badge_html( $source_plugin, 0, 0 ),
		);
	}

	/**
	 * Safe wrapper around is_plugin_active().
	 *
	 * @param string $plugin Plugin basename.
	 * @return bool
	 */
	private function is_wp_plugin_active( $plugin ) {
		if ( ! function_exists( 'is_plugin_active' ) ) {
			require_once ABSPATH . 'wp-admin/includes/plugin.php';
		}
		return function_exists( 'is_plugin_active' ) && is_plugin_active( $plugin );
	}
}
