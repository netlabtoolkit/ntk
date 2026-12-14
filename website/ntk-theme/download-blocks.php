<?php
/*
	Template Name: Download (blocks)
 *
 * Everything on this page is edited in the block editor; the release
 * notes come from GitHub through the shortcodes in inc/ntk-releases.php.
 *
 * @package ntk
 */

// Release notes from GitHub releases: [ntk_release_notes], [ntk_version],
// [ntk_release_date] in the page content (see inc/ntk-releases.php).
require_once get_template_directory() . '/inc/ntk-releases.php';

// The Download buttons link to this page with ?ntk_get=mac (or win): it
// sends the browser straight to the latest release's zip on GitHub, so
// the buttons never change when the zip's name does (it has the version
// in it). A link field in the block editor can't hold a shortcode.
if ( isset( $_GET['ntk_get'] ) ) {
	wp_redirect( ntk_releases_download_url( sanitize_key( $_GET['ntk_get'] ) ), 302 );
	exit;
}

get_header(); ?>

<?php if ( has_post_thumbnail() ) : ?>
	<?php the_post_thumbnail( 'full', array( 'class' => 'featured-image' ) ); ?>
<?php endif; ?>

	<div id="primary" class="container content-area">
		<main id="main" class="row site-main" role="main">

			<?php while ( have_posts() ) : the_post(); ?>

				<article id="post-<?php the_ID(); ?>" <?php post_class(); ?>>
					<div class="col-xs-12 post-content">
						<?php // max-width instead of col-md-* offsets: widens smoothly, no jump at breakpoints. ?>
						<div style="max-width: 750px; margin: 0 auto;">
							<?php the_content(); ?>
						</div>
					</div>
				</article><!-- #post-## -->

			<?php endwhile; ?>

		</main><!-- #main -->
	</div><!-- #primary -->

<?php get_footer(); ?>
