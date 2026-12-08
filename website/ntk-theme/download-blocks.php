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
