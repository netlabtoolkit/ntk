define(['jquery', 'utils/miniMarkdown'], function($, miniMarkdown) {
	'use strict';

	// The toolbar's version line, and what's new when there's an update.
	//
	// Compares the installed version (package.json) with the published
	// GitHub releases - not master's package.json, which runs ahead of
	// the downloads between a version bump and the release. When newer
	// releases exist, the version line becomes "UPDATE AVAILABLE", and
	// clicking it shows each newer release's notes, newest first, with a
	// download button for this platform. Offline, or if GitHub doesn't
	// answer, it just shows the version.

	var RELEASES_URL = 'https://api.github.com/repos/netlabtoolkit/ntk/releases?per_page=30';
	var DOWNLOAD_PAGE = 'https://www.netlabtoolkit.org/download/';

	function parts(v) {
		return String(v || '').replace(/^v/, '').split('.').map(function(n) { return parseInt(n, 10) || 0; });
	}

	// 1 if a is newer than b, -1 if older, 0 if the same.
	function compare(a, b) {
		var x = parts(a), y = parts(b);
		for(var i = 0; i < Math.max(x.length, y.length); i++) {
			var d = (x[i] || 0) - (y[i] || 0);
			if(d) { return d > 0 ? 1 : -1; }
		}
		return 0;
	}

	// Published releases newer than the installed version, newest first.
	function newerReleases(releases, current) {
		return (releases || []).filter(function(r) {
			return r && !r.draft && !r.prerelease && compare(r.tag_name, current) > 0;
		}).sort(function(a, b) { return compare(b.tag_name, a.tag_name); });
	}

	// This computer's download from a release: the Mac or Windows zip.
	function assetFor(release) {
		var win = /Win/i.test(navigator.platform || navigator.userAgent);
		// Old names (NTK-darwin-arm64.zip, NTK-win32-x64.zip) and
		// versioned ones (NTK-2026.21.0-mac-arm64.zip, ...-win-x64.zip).
		var want = win ? /-win/i : /-(mac|darwin)/i;   // -win: "darwin" contains win
		var mine = (release.assets || []).filter(function(a) { return want.test(a.name); });
		// The Mac disk image (drag to Applications) over the zip, when there is one.
		var asset = mine.filter(function(a) { return /\.dmg$/i.test(a.name); })[0] || mine[0];
		return asset ? asset.browser_download_url : null;
	}

	function esc(s) {
		return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}

	function closePanel() {
		$('.ntkUpdatePanel, .ntkUpdateShade').remove();
		$(document).off('keydown.ntkUpdate');
	}

	function showPanel(current, newer) {
		closePanel();
		var latest = newer[0];
		var version = latest.tag_name.replace(/^v/, '');
		var download = assetFor(latest);
		var html = '<div class="ntkUpdateShade"></div>' +
			'<div class="ntkUpdatePanel" role="dialog" aria-label="NTK update">' +
			'<button type="button" class="ntkUpdateClose" title="Close (Esc)">&times;</button>' +
			'<h2>NTK ' + esc(version) + ' is available</h2>' +
			'<p class="ntkUpdateHave">You have ' + esc(current) +
			(newer.length > 1 ? '. What\'s new in the ' + newer.length + ' releases since:' : '. What\'s new:') + '</p>' +
			'<div class="ntkUpdateNotes">' +
			newer.map(function(r) {
				var date = (r.published_at || '').slice(0, 10);
				return '<section><h3>' + esc(r.name || r.tag_name) + (date ? ' <span>' + esc(date) + '</span>' : '') + '</h3>' +
					miniMarkdown(r.body || '') + '</section>';
			}).join('') +
			'</div>' +
			'<div class="ntkUpdateButtons">' +
			(download ? '<a class="ntkUpdateDownload" href="' + esc(download) + '" target="_blank" title="Downloads the zip in your browser. Quit NTK, then replace NTK.app (or the NTK folder on Windows) with the new one - your patch is kept.">Download ' + esc(version) + '</a>' : '') +
			'<a class="ntkUpdateLink" href="' + esc(DOWNLOAD_PAGE) + '" target="_blank">download page</a>' +
			'<a class="ntkUpdateLink" href="' + esc(latest.html_url) + '" target="_blank">on GitHub</a>' +
			'</div>' +
			'<p class="ntkUpdateHow">Quit NTK, then replace NTK.app with the new one (on Windows, the NTK folder). Your patch is kept. Board firmware: the notes say when it changed.</p>' +
			'</div>';
		$('body').append(html);
		$('.ntkUpdateShade, .ntkUpdateClose').on('click', closePanel);
		$(document).on('keydown.ntkUpdate', function(e) { if(e.key === 'Escape') { closePanel(); } });
	}

	// Fills the toolbar's version line. `releases` can be passed in (tests);
	// otherwise they're fetched from GitHub.
	function check(current, releases) {
		var $settings = $('#toolBarRegion .settings');
		var show = function(list) {
			$settings.find('.version').remove();
			var newer = newerReleases(list, current);
			if(!newer.length) {
				$settings.append('<div class="version">v' + esc(current) + '</div>');
				return;
			}
			var $line = $('<div class="version"><a href="#" title="NTK ' + esc(newer[0].tag_name.replace(/^v/, '')) + ' is available (you have ' + esc(current) + '). Click to see what\'s new.">UPDATE</a></div>');
			$line.find('a').on('click', function(e) {
				e.preventDefault();
				showPanel(current, newer);
			});
			$settings.append($line);
		};
		if(releases) { show(releases); return; }
		$.ajax({url: RELEASES_URL, dataType: 'json', timeout: 10000,
			headers: {'Accept': 'application/vnd.github+json'}})
			.done(show)
			.fail(function() { show([]); });
	}

	return {check: check, compare: compare, newerReleases: newerReleases, close: closePanel};
});
