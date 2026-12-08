<?php
/**
 * NTK release notes on the website, straight from GitHub releases.
 *
 * The release process already publishes each release on GitHub
 * (gh release create, with the notes). These shortcodes show those notes
 * on the Download page, so nothing is copied by hand:
 *
 *   [ntk_version]          the latest version, e.g. 2026.19.0
 *   [ntk_release_date]     its release date, e.g. 4 December 2026
 *   [ntk_release_notes]    the latest release's notes in full, then the
 *                          earlier ones folded (count="6" sets how many
 *                          releases in all; latest="1" shows only the
 *                          latest)
 *
 * Shortcodes work anywhere in the block editor's content, including
 * button text ("DOWNLOAD NTK [ntk_version] - APPLE SILICON").
 *
 * Cached for an hour, so a new release shows up within the hour. To see
 * it straight away, open the page while logged in with ?ntk_refresh=1
 * added to its address. If GitHub can't be reached, the last copy that
 * loaded is shown.
 *
 * Copy to wp-content/themes/ntk/inc/ with Parsedown.php beside it;
 * download-blocks.php loads it.
 */

require_once __DIR__ . '/Parsedown.php';

if ( ! defined( 'NTK_RELEASES_API' ) ) {
	define( 'NTK_RELEASES_API', 'https://api.github.com/repos/netlabtoolkit/ntk/releases?per_page=20' );
}
define( 'NTK_RELEASES_PAGE', 'https://github.com/netlabtoolkit/ntk/releases' );
define( 'NTK_RELEASES_CACHE', HOUR_IN_SECONDS );

/**
 * Published releases, newest first: each an array with version, tag,
 * date (a timestamp), url and body (Markdown). Empty if none could be
 * loaded.
 */
function ntk_releases_fetch() {
	static $releases = null;
	if ( $releases !== null ) {
		return $releases;
	}
	$key  = 'ntk_releases';
	$last = 'ntk_releases_last';

	$refresh = isset( $_GET['ntk_refresh'] ) && current_user_can( 'edit_pages' );
	if ( ! $refresh ) {
		$cached = get_transient( $key );
		if ( is_array( $cached ) ) {
			return $releases = $cached;
		}
	}

	$resp = wp_remote_get( NTK_RELEASES_API, array(
		'timeout' => 8,
		'headers' => array(
			'Accept'     => 'application/vnd.github+json',
			'User-Agent' => 'netlabtoolkit.org',
		),
	) );
	$code = is_wp_error( $resp ) ? 0 : wp_remote_retrieve_response_code( $resp );
	$list = $code === 200 ? json_decode( wp_remote_retrieve_body( $resp ), true ) : null;

	if ( is_array( $list ) ) {
		$releases = array();
		foreach ( $list as $r ) {
			if ( ! empty( $r['draft'] ) || ! empty( $r['prerelease'] ) ) {
				continue;
			}
			$tag = isset( $r['tag_name'] ) ? $r['tag_name'] : '';
			$releases[] = array(
				'version' => ltrim( $tag, 'v' ),
				'tag'     => $tag,
				'date'    => strtotime( $r['published_at'] ),
				'url'     => $r['html_url'],
				'body'    => isset( $r['body'] ) ? $r['body'] : '',
			);
		}
		set_transient( $key, $releases, NTK_RELEASES_CACHE );
		update_option( $last, $releases, false );
		return $releases;
	}

	// GitHub unreachable, erroring or rate-limited: the last good copy,
	// retried in a few minutes.
	$releases = get_option( $last );
	if ( ! is_array( $releases ) ) {
		$releases = array();
	}
	set_transient( $key, $releases, 5 * MINUTE_IN_SECONDS );
	return $releases;
}

/** A release date the way the site writes dates: 4 December 2026. */
function ntk_releases_date( $timestamp ) {
	return $timestamp ? date_i18n( 'j F Y', $timestamp ) : '';
}

/**
 * Release notes Markdown as HTML. Headings drop one level (the notes'
 * "## New" sits under the version's own heading), and the notes' HTML is
 * escaped (safe mode) - they are plain Markdown.
 */
function ntk_releases_html( $md, $shift = 1 ) {
	$md = preg_replace( '/^(#{1,5})(?=\s)/m', str_repeat( '#', $shift ) . '$1', $md );
	$pd = new Parsedown();
	$pd->setSafeMode( true );
	return $pd->text( $md );
}

function ntk_releases_shortcode_version() {
	$r = ntk_releases_fetch();
	return $r ? esc_html( $r[0]['version'] ) : '';
}

function ntk_releases_shortcode_date() {
	$r = ntk_releases_fetch();
	return $r ? esc_html( ntk_releases_date( $r[0]['date'] ) ) : '';
}

function ntk_releases_shortcode_notes( $atts ) {
	$atts  = shortcode_atts( array( 'count' => 6, 'latest' => 0 ), $atts, 'ntk_release_notes' );
	$count = $atts['latest'] ? 1 : max( 1, (int) $atts['count'] );
	$all   = ntk_releases_fetch();
	if ( ! $all ) {
		return '<p class="ntk-releases-missing">The release notes couldn\'t be loaded just now. They are always on <a href="' . esc_url( NTK_RELEASES_PAGE ) . '">GitHub releases</a>.</p>';
	}
	$out = '<div class="ntk-releases">';
	foreach ( array_slice( $all, 0, $count ) as $i => $r ) {
		$title = 'Version ' . esc_html( $r['version'] );
		$meta  = '<p class="ntk-release-meta">Released ' . esc_html( ntk_releases_date( $r['date'] ) )
			. ' &middot; <a href="' . esc_url( $r['url'] ) . '">on GitHub</a></p>';
		if ( $i === 0 ) {
			$out .= '<section class="ntk-release ntk-release-latest">'
				. '<h2 class="wp-block-heading" id="latest-release">' . $title . '</h2>' . $meta
				. ntk_releases_html( $r['body'] ) . '</section>';
			if ( $count > 1 && count( $all ) > 1 ) {
				$out .= '<h2 class="wp-block-heading" id="earlier-releases">Earlier releases</h2>';
			}
		} else {
			$out .= '<details class="ntk-release">'
				. '<summary><strong>' . $title . '</strong> &ndash; ' . esc_html( ntk_releases_date( $r['date'] ) ) . '</summary>'
				. $meta . ntk_releases_html( $r['body'], 2 ) . '</details>';
		}
	}
	$out .= '<p class="ntk-releases-more">All releases, with their downloads, are on <a href="' . esc_url( NTK_RELEASES_PAGE ) . '">GitHub releases</a>.</p>';
	$out .= '</div>';
	$out .= '<style>
.ntk-releases details.ntk-release { border-top: 1px solid #ddd; padding: 10px 0; }
.ntk-releases details.ntk-release summary { cursor: pointer; }
.ntk-releases details.ntk-release[open] summary { margin-bottom: 8px; }
.ntk-releases .ntk-release-meta { color: #777; margin-top: -6px; }
.ntk-releases ul { margin-bottom: 1em; }
</style>';
	return $out;
}

add_shortcode( 'ntk_version', 'ntk_releases_shortcode_version' );
add_shortcode( 'ntk_release_date', 'ntk_releases_shortcode_date' );
add_shortcode( 'ntk_release_notes', 'ntk_releases_shortcode_notes' );
