<?php
/**
 * WordPress Admin Menu, OAuth callback handler, and asset enqueuing for Form2Sheet.
 *
 * @package Form2Sheet
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class F2S_Admin
 */
class F2S_Admin {

	/**
	 * Singleton instance.
	 *
	 * @var F2S_Admin|null
	 */
	private static $instance = null;

	/**
	 * Menu hook suffix.
	 *
	 * @var string
	 */
	private $hook_suffix = '';

	/**
	 * Get singleton instance.
	 *
	 * @return F2S_Admin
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
		add_action( 'admin_menu', array( $this, 'register_menu' ), 30 );
		add_action( 'admin_head', array( $this, 'print_menu_icon_styles' ) );
		add_action( 'admin_init', array( $this, 'handle_oauth_callback' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_assets' ) );
		add_filter( 'plugin_action_links_' . F2S_PLUGIN_BASENAME, array( $this, 'add_plugin_action_links' ), 99 );
	}

	/**
	 * Match WordPress core sidebar icon active/hover white color.
	 */
	public function print_menu_icon_styles() {
		echo '<style>#adminmenu .toplevel_page_form2sheet.current .wp-menu-image.svg,#adminmenu .toplevel_page_form2sheet:hover .wp-menu-image.svg{filter:brightness(0) invert(1);}</style>';
	}

	/**
	 * Register top-level Form2Sheet admin menu.
	 */
	public function register_menu() {
		$icon_svg = 'data:image/svg+xml;base64,' . base64_encode( '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><path fill="#a7aaad" fill-rule="evenodd" clip-rule="evenodd" d="M5 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm-.5 1.5V7h11V4.5h-11zm0 4v7h3v-7h-3zm4.5 0v7h6.5v-7H9z"/></svg>' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode

		$this->hook_suffix = add_menu_page(
			__( 'Form2Sheet', 'form2sheet' ),
			__( 'Form2Sheet', 'form2sheet' ),
			'manage_options',
			'form2sheet',
			array( $this, 'render_app_shell' ),
			$icon_svg,
			58
		);
	}

	/**
	 * Process Google OAuth 2.0 callback redirect.
	 */
	public function handle_oauth_callback() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( ! isset( $_GET['page'], $_GET['f2s_oauth_callback'] ) || 'form2sheet' !== $_GET['page'] ) {
			return;
		}

		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( isset( $_GET['error'] ) ) {
			// phpcs:ignore WordPress.Security.NonceVerification.Recommended
			$err = sanitize_text_field( wp_unslash( $_GET['error'] ) );
			set_transient(
				'f2s_oauth_notice_' . get_current_user_id(),
				array(
					'type'    => 'error',
					'message' => $err,
				),
				60
			);
			wp_safe_redirect(
				add_query_arg(
					array(
						'page' => 'form2sheet',
						'tab'  => 'settings',
					),
					admin_url( 'admin.php' )
				)
			);
			exit;
		}

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$code = isset( $_GET['code'] ) ? sanitize_text_field( wp_unslash( $_GET['code'] ) ) : '';
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$state = isset( $_GET['state'] ) ? sanitize_text_field( wp_unslash( $_GET['state'] ) ) : '';

		if ( '' === $code || '' === $state ) {
			return;
		}

		$result = F2S_Google_OAuth::handle_callback( $code, $state );

		if ( is_wp_error( $result ) ) {
			set_transient(
				'f2s_oauth_notice_' . get_current_user_id(),
				array(
					'type'    => 'error',
					'message' => $result->get_error_message(),
				),
				60
			);
			wp_safe_redirect(
				add_query_arg(
					array(
						'page' => 'form2sheet',
						'tab'  => 'settings',
					),
					admin_url( 'admin.php' )
				)
			);
			exit;
		}

		set_transient(
			'f2s_oauth_notice_' . get_current_user_id(),
			array(
				'type'    => 'success',
				'message' => __( 'Google account connected successfully!', 'form2sheet' ),
			),
			60
		);

		wp_safe_redirect(
			add_query_arg(
				array(
					'page' => 'form2sheet',
					'tab'  => 'settings',
				),
				admin_url( 'admin.php' )
			)
		);
		exit;
	}

	/**
	 * Enqueue admin CSS and JS only on Form2Sheet screens.
	 *
	 * @param string $hook Current admin page hook.
	 */
	public function enqueue_assets( $hook ) {
		if ( $hook !== $this->hook_suffix ) {
			return;
		}

		$css_path = F2S_PLUGIN_DIR . 'assets/css/admin.css';
		$js_path  = F2S_PLUGIN_DIR . 'assets/js/admin.js';
		$css_ver  = F2S_VERSION . ( file_exists( $css_path ) ? '.' . filemtime( $css_path ) : '' );
		$js_ver   = F2S_VERSION . ( file_exists( $js_path ) ? '.' . filemtime( $js_path ) : '' );

		wp_enqueue_style(
			'f2s-admin-css',
			F2S_PLUGIN_URL . 'assets/css/admin.css',
			array(),
			$css_ver
		);

		wp_enqueue_script(
			'f2s-admin-js',
			F2S_PLUGIN_URL . 'assets/js/admin.js',
			array( 'wp-i18n' ),
			$js_ver,
			true
		);
		wp_set_script_translations( 'f2s-admin-js', 'form2sheet', F2S_PLUGIN_DIR . 'languages' );

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$initial_tab = isset( $_GET['tab'] ) ? sanitize_key( wp_unslash( $_GET['tab'] ) ) : 'dashboard';
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$initial_source = isset( $_GET['source'] ) ? sanitize_key( wp_unslash( $_GET['source'] ) ) : '';
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$initial_form_id = isset( $_GET['form_id'] ) ? absint( $_GET['form_id'] ) : 0;

		$notice_key    = 'f2s_oauth_notice_' . get_current_user_id();
		$oauth_notice  = get_transient( $notice_key );
		$oauth_success = 0;
		$oauth_error   = '';

		if ( is_array( $oauth_notice ) ) {
			delete_transient( $notice_key );
			if ( isset( $oauth_notice['type'] ) && 'success' === $oauth_notice['type'] ) {
				$oauth_success = 1;
			} elseif ( ! empty( $oauth_notice['message'] ) ) {
				$oauth_error = (string) $oauth_notice['message'];
			}
		}

		wp_localize_script(
			'f2s-admin-js',
			'f2sAdmin',
			array(
				'ajaxUrl'       => admin_url( 'admin-ajax.php' ),
				'nonce'         => wp_create_nonce( 'f2s_admin_nonce' ),
				'initialTab'    => $initial_tab,
				'initialSource' => $initial_source,
				'initialFormId' => $initial_form_id,
				'oauthSuccess'  => $oauth_success,
				'oauthError'    => $oauth_error,
				'siteUrl'       => site_url(),
				'i18n'          => array(
					'confirmDisconnect' => __( 'Disconnect this Google account? Active integrations using it will pause until reconnected.', 'form2sheet' ),
					'confirmDeleteFeed' => __( 'Delete this Google Sheet integration? Existing rows in Google Sheets will not be deleted.', 'form2sheet' ),
					'confirmClearLogs'  => __( 'Clear all sync logs? This action cannot be undone.', 'form2sheet' ),
					'copied'            => __( 'Copied to clipboard!', 'form2sheet' ),
				),
			)
		);
	}

	/**
	 * Add Settings & Setup Wizard links on the Plugins screen.
	 *
	 * @param array $links Existing action links.
	 * @return array
	 */
	public function add_plugin_action_links( $links ) {
		$settings_url = admin_url( 'admin.php?page=form2sheet&tab=settings' );
		$wizard_url   = admin_url( 'admin.php?page=form2sheet&tab=wizard' );

		$custom = array(
			'settings' => '<a href="' . esc_url( $settings_url ) . '">' . esc_html__( 'Settings', 'form2sheet' ) . '</a>',
			'wizard'   => '<a href="' . esc_url( $wizard_url ) . '">' . esc_html__( 'Setup Wizard', 'form2sheet' ) . '</a>',
		);

		foreach ( $links as $key => $link_html ) {
			if ( 'settings' === $key || false !== strpos( (string) $link_html, 'subview=form2sheet' ) ) {
				unset( $links[ $key ] );
			}
		}

		return array_merge( $custom, $links );
	}

	/**
	 * Render the Form2Sheet SPA container.
	 */
	public function render_app_shell() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to access this page.', 'form2sheet' ) );
		}
		include F2S_PLUGIN_DIR . 'admin/views/app-shell.php';
	}
}
