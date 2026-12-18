<?php
/**
 * Plugin Name:       Form2Sheet - Forms to Google Sheets Sync
 * Plugin URI:        https://fullstackdude.com/
 * Description:       Sync Gravity Forms and Fluent Forms to Google Sheets in real time with OAuth 2.0, multi-account routing, smart mapping, and conditional logic.
 * Version:           1.0.0
 * Requires at least: 6.2
 * Requires PHP:      7.4
 * Author:            Abhishek Kumbhani
 * Author URI:        https://profiles.wordpress.org/abhishekkumbhani/
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       form2sheet
 * Domain Path:       /languages
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'F2S_VERSION', '1.0.0' );
define( 'F2S_PLUGIN_FILE', __FILE__ );
define( 'F2S_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'F2S_PLUGIN_URL', plugin_dir_url( __FILE__ ) );
define( 'F2S_PLUGIN_BASENAME', plugin_basename( __FILE__ ) );
define( 'F2S_DB_VERSION', '1.0.1' );

/**
 * Main Form2Sheet bootstrap class.
 */
final class Form2Sheet {

	/**
	 * Singleton instance.
	 *
	 * @var Form2Sheet|null
	 */
	private static $instance = null;

	/**
	 * Get singleton instance.
	 *
	 * @return Form2Sheet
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
		$this->load_dependencies();
		$this->init_hooks();
	}

	/**
	 * Register lazy autoloader and load only essential runtime hooks.
	 */
	private function load_dependencies() {
		spl_autoload_register( array( $this, 'autoload_class' ) );

		require_once F2S_PLUGIN_DIR . 'includes/class-f2s-module-manager.php';
		require_once F2S_PLUGIN_DIR . 'includes/class-f2s-sync-engine.php';

		if ( is_admin() ) {
			require_once F2S_PLUGIN_DIR . 'includes/class-f2s-admin.php';
		}

		if ( wp_doing_ajax() ) {
			require_once F2S_PLUGIN_DIR . 'includes/class-f2s-ajax.php';
		}
	}

	/**
	 * Lazy-load F2S_* classes on first use so frontend pages never parse unused code.
	 *
	 * @param string $class_name Class name.
	 */
	public function autoload_class( $class_name ) {
		if ( 0 !== strpos( $class_name, 'F2S_' ) ) {
			return;
		}

		$slug = strtolower( str_replace( '_', '-', $class_name ) );

		$paths = array(
			F2S_PLUGIN_DIR . 'includes/class-' . $slug . '.php',
			F2S_PLUGIN_DIR . 'includes/modules/class-' . $slug . '.php',
			F2S_PLUGIN_DIR . 'includes/modules/interface-' . str_replace( '-interface', '', $slug ) . '.php',
		);

		foreach ( $paths as $file ) {
			if ( file_exists( $file ) ) {
				require_once $file;
				return;
			}
		}
	}

	/**
	 * Initialize WordPress and active form module hooks.
	 */
	private function init_hooks() {
		add_action( 'plugins_loaded', array( $this, 'on_plugins_loaded' ), 5 );
		// The schedule interval is supplied dynamically by F2S_Activator.
		// phpcs:ignore WordPress.WP.CronInterval.ChangeDetected
		add_filter( 'cron_schedules', array( 'F2S_Activator', 'add_cron_interval' ) );

		if ( is_admin() ) {
			add_action( 'admin_init', array( 'F2S_Activator', 'maybe_upgrade_db' ) );
			F2S_Admin::instance();
		}

		if ( wp_doing_ajax() ) {
			F2S_Ajax::instance();
		}

		F2S_Sync_Engine::instance();
	}

	/**
	 * Initialize only enabled & active form integration modules after all plugins load.
	 */
	public function on_plugins_loaded() {
		F2S_Module_Manager::instance()->boot_enabled_modules();

		if ( is_admin() && empty( F2S_Module_Manager::instance()->get_installed_modules() ) ) {
			add_action( 'admin_notices', array( $this, 'no_supported_forms_notice' ) );
		}
	}

	/**
	 * Display admin notice if no supported form plugin is currently active.
	 */
	public function no_supported_forms_notice() {
		if ( ! current_user_can( 'activate_plugins' ) ) {
			return;
		}
		?>
		<div class="notice notice-info is-dismissible">
			<p>
				<strong><?php esc_html_e( 'Form2Sheet', 'form2sheet' ); ?>:</strong>
				<?php esc_html_e( 'Install and activate a supported form plugin (Gravity Forms or Fluent Forms) to start syncing submissions to Google Sheets.', 'form2sheet' ); ?>
			</p>
		</div>
		<?php
	}
}

register_activation_hook( __FILE__, array( 'F2S_Activator', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'F2S_Activator', 'deactivate' ) );

Form2Sheet::instance();
