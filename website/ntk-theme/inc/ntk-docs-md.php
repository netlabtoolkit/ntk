<?php
/**
 * NTK help pages from the repo's docs/*.md
 *
 * A widget page using the "Documentation (md)" template shows
 * docs/<page slug>.md from GitHub instead of its WordPress text, so the
 * website and the repo can't drift apart (plans/website-docs.md, option
 * C'). Pages with no .md in the repo render exactly as before.
 *
 * - Fetched from raw.githubusercontent.com and cached for an hour. If
 *   GitHub can't be reached, the last copy that loaded is shown.
 * - Logged-in editors can add ?ntk_refresh=1 to a page's address to
 *   load the latest .md straight away.
 * - The .md's "# Title" and "## Contents" are left out: the page has its
 *   WordPress title, and the sidebar's "On This Page" lists the
 *   sections instead.
 * - Each heading gets an anchor from its text, spaces to hyphens
 *   ("How it works" -> #How-it-works), matching the Contents links the
 *   docs use, so links between sections work.
 * - Images (images/x.png) load from the repo's docs/images.
 * - A page can show a different .md or branch: custom fields ntk_doc
 *   (e.g. neopixel) and ntk_doc_ref (e.g. dev). Logged-in editors can
 *   also try one out with ?ntk_doc=neopixel&ntk_ref=dev in the address.
 *
 * Copy to wp-content/themes/ntk/inc/ with Parsedown.php beside it;
 * page-documentation-md.php loads it.
 */

// Which branch the site shows. master is what the released app's docs
// match; dev runs ahead of the release.
if ( ! defined( 'NTK_DOCS_REF' ) ) {
	define( 'NTK_DOCS_REF', 'master' );
}
define( 'NTK_DOCS_RAW', 'https://raw.githubusercontent.com/netlabtoolkit/ntk/' );
define( 'NTK_DOCS_CACHE', HOUR_IN_SECONDS );

require_once __DIR__ . '/Parsedown.php';

/**
 * Which .md and branch a page shows: its slug and NTK_DOCS_REF, unless
 * its ntk_doc / ntk_doc_ref custom fields say otherwise, or (for a
 * logged-in editor) ?ntk_doc= / ?ntk_ref= in the address.
 *
 * @return array slug, ref
 */
function ntk_docs_md_source( $post_id ) {
	$slug = get_post_field( 'post_name', $post_id );
	$ref  = NTK_DOCS_REF;
	$meta_slug = get_post_meta( $post_id, 'ntk_doc', true );
	$meta_ref  = get_post_meta( $post_id, 'ntk_doc_ref', true );
	if ( $meta_slug ) { $slug = $meta_slug; }
	if ( $meta_ref ) { $ref = $meta_ref; }
	if ( current_user_can( 'edit_pages' ) ) {
		if ( ! empty( $_GET['ntk_doc'] ) ) { $slug = wp_unslash( $_GET['ntk_doc'] ); }
		if ( ! empty( $_GET['ntk_ref'] ) ) { $ref = wp_unslash( $_GET['ntk_ref'] ); }
	}
	return array(
		'slug' => sanitize_title( $slug ),
		// Branch or tag names: letters, digits, . _ - /
		'ref'  => preg_replace( '/[^A-Za-z0-9._\/-]/', '', $ref ),
	);
}

/**
 * The .md text for a slug on a branch, or null when the repo has none.
 */
function ntk_docs_md_fetch( $slug, $ref = NTK_DOCS_REF ) {
	$slug = sanitize_title( $slug );
	if ( $slug === '' || $ref === '' ) {
		return null;
	}
	$key  = 'ntk_md_' . md5( $ref . '/' . $slug );
	$last = 'ntk_md_last_' . md5( $ref . '/' . $slug );

	global $ntk_docs_md_how;
	$refresh = isset( $_GET['ntk_refresh'] ) && current_user_can( 'edit_pages' );
	if ( ! $refresh ) {
		$cached = get_transient( $key );
		if ( $cached !== false ) {
			$ntk_docs_md_how = 'cache';
			return $cached === '' ? null : $cached;
		}
	}

	$url = NTK_DOCS_RAW . $ref . '/docs/' . $slug . '.md';
	if ( $refresh ) {
		// GitHub's raw server caches each file for 5 minutes, so a refresh
		// just after a push could re-cache the old text for another hour.
		// A one-off query string skips its cache.
		$url .= '?t=' . time();
	}
	$resp = wp_remote_get( $url, array( 'timeout' => 5 ) );
	$code = is_wp_error( $resp ) ? 0 : wp_remote_retrieve_response_code( $resp );

	$ntk_docs_md_how = ( $refresh ? 'refresh, ' : '' ) . 'github ' . ( is_wp_error( $resp ) ? 'error: ' . $resp->get_error_message() : $code );
	if ( $code === 200 ) {
		$md = wp_remote_retrieve_body( $resp );
		set_transient( $key, $md, NTK_DOCS_CACHE );
		update_option( $last, $md, false );
		return $md;
	}
	if ( $code === 404 ) {
		// No .md for this page: remember that too, so pages without one
		// don't ask GitHub on every view.
		set_transient( $key, '', NTK_DOCS_CACHE );
		return null;
	}
	// GitHub unreachable or erroring: the last good copy, retried soon.
	$md = get_option( $last );
	if ( $md ) {
		set_transient( $key, $md, 5 * MINUTE_IN_SECONDS );
		return $md;
	}
	return null;
}

/**
 * The anchor for a heading: its text with spaces as hyphens, case kept -
 * the form the docs' Contents links use.
 */
function ntk_docs_md_anchor( $text ) {
	$text = trim( html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES, 'UTF-8' ) );
	return preg_replace( '/\s+/', '-', $text );
}

/**
 * Renders .md text for the page.
 *
 * @param string $md      the .md text
 * @param string $excerpt the page's short description, if it has one -
 *                        an opening line of the .md that says the same
 *                        is left out, so it isn't shown twice
 * @param string $ref     the branch the .md came from (for its images)
 * @return array html, sections (array of id, title), has_images
 */
function ntk_docs_md_render( $md, $excerpt = '', $ref = NTK_DOCS_REF ) {
	$md = str_replace( "\r\n", "\n", $md );
	// "# Title"
	$md = preg_replace( '/\A\s*#[ \t]+[^\n]*\n/', '', $md );
	// "## Contents" and its list, up to the next section
	$md = preg_replace( '/^##[ \t]+Contents[ \t]*\n.*?(?=^##[ \t])/ms', '', $md );

	// An opening one-line description matching the page's excerpt.
	if ( $excerpt !== '' ) {
		$norm = function ( $s ) {
			return strtolower( rtrim( trim( wp_strip_all_tags( $s ) ), '.' ) );
		};
		if ( preg_match( '/\A\s*([^\n<#][^\n]*)\n\n/', $md, $m ) && $norm( $m[1] ) === $norm( $excerpt ) ) {
			$md = substr( $md, strlen( $m[0] ) );
		}
	}

	$parsedown = new Parsedown();
	$html      = $parsedown->text( $md );

	// Images: images/x.png -> the repo's docs/images/x.png
	$base = NTK_DOCS_RAW . $ref . '/docs/';
	$html = preg_replace( '/(<img\b[^>]*?\ssrc=")(?!https?:|\/)([^"]+)"/i', '$1' . $base . '$2"', $html );

	// Links to another doc (trigger-and-next.md) -> that page on this
	// site; links outside docs/ (../plans/...) -> GitHub.
	$html = preg_replace( '/href="([a-z0-9-]+)\.md(#[^"]*)?"/i', 'href="/documentation/widgets/$1/$2"', $html );
	$html = preg_replace( '/href="\.\.\/([^"]+)"/', 'href="https://github.com/netlabtoolkit/ntk/blob/' . $ref . '/$1"', $html );

	$sections = array();
	$html     = preg_replace_callback(
		'/<h([2-4])>(.*?)<\/h\1>/s',
		function ( $m ) use ( &$sections ) {
			$id = ntk_docs_md_anchor( $m[2] );
			if ( $m[1] === '2' ) {
				$sections[] = array( 'id' => $id, 'title' => trim( wp_strip_all_tags( $m[2] ) ) );
			}
			return '<h' . $m[1] . ' id="' . esc_attr( $id ) . '">' . $m[2] . '</h' . $m[1] . '>';
		},
		$html
	);

	return array(
		'html'       => $html,
		'sections'   => $sections,
		'has_images' => stripos( $html, '<img' ) !== false,
	);
}
