define(['jquery', 'utils/miniMarkdown'], function($, miniMarkdown) {
	'use strict';

	// The toolbar's version line, and what's new when there's an update.
	//
	// Compares the installed version (package.json) with the published
	// GitHub releases - not master's package.json, which runs ahead of
	// the downloads between a version bump and the release. When newer
	// releases exist, the version line becomes "UPDATE", and clicking it
	// shows each newer release's notes, newest first, with a download
	// button for this platform. Offline, or if GitHub doesn't answer, it
	// just shows the version. A new release also gets a brief notice at
	// launch (showBrief), once per version: "Not now" dismisses it.

	var RELEASES_URL = 'https://api.github.com/repos/netlabtoolkit/ntk/releases?per_page=30';
	var DOWNLOAD_PAGE = 'https://www.netlabtoolkit.org/download/';

	// Versions are semantic (2.0.0, 2.0.0-beta.1) from NTK 2 on
	// (plans/versioning.md). Before that they were year-based
	// (2026.21.0); those all count as older than any 2.x, or a 2026.x
	// copy would never be told about 2.0.
	function parse(v) {
		var s = String(v || '').replace(/^v/, ''),
			dash = s.indexOf('-'),
			core = (dash === -1 ? s : s.slice(0, dash)).split('.').map(function(n) { return parseInt(n, 10) || 0; }),
			pre = dash === -1 ? [] : s.slice(dash + 1).split('.');
		return {core: core, pre: pre, yearBased: core[0] >= 2000};
	}

	// Pre-release identifiers, as semver: numbers compare as numbers and
	// below words ("alpha" < "beta" < "rc"), and more parts is newer.
	function comparePre(x, y) {
		for(var i = 0; i < Math.max(x.length, y.length); i++) {
			if(x[i] === undefined) { return -1; }
			if(y[i] === undefined) { return 1; }
			var nx = /^\d+$/.test(x[i]), ny = /^\d+$/.test(y[i]);
			if(nx && ny) {
				var d = parseInt(x[i], 10) - parseInt(y[i], 10);
				if(d) { return d > 0 ? 1 : -1; }
			}
			else if(nx !== ny) { return nx ? -1 : 1; }
			else if(x[i] !== y[i]) { return x[i] > y[i] ? 1 : -1; }
		}
		return 0;
	}

	// 1 if a is newer than b, -1 if older, 0 if the same.
	function compare(a, b) {
		var x = parse(a), y = parse(b);
		if(x.yearBased !== y.yearBased) { return x.yearBased ? -1 : 1; }
		for(var i = 0; i < Math.max(x.core.length, y.core.length); i++) {
			var d = (x.core[i] || 0) - (y.core[i] || 0);
			if(d) { return d > 0 ? 1 : -1; }
		}
		// Same release: a pre-release (2.0.0-beta.1) is older than it.
		if(!x.pre.length || !y.pre.length) { return x.pre.length === y.pre.length ? 0 : (x.pre.length ? -1 : 1); }
		return comparePre(x.pre, y.pre);
	}

	// Published releases newer than the installed version, newest first.
	// Pre-releases (alphas, betas) only for someone already on one.
	function newerReleases(releases, current) {
		var onPre = parse(current).pre.length > 0;
		return (releases || []).filter(function(r) {
			return r && !r.draft && (onPre || !r.prerelease) && compare(r.tag_name, current) > 0;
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

	// The brief notice at launch: which version, Download, What's new,
	// Not now. Shown once per release - dismissing it remembers the
	// version, so it doesn't come back every launch (Phil, 2026-12-16);
	// the toolbar's UPDATE stays.
	var DISMISSED_KEY = 'ntkUpdateDismissed';

	function dismissedVersion() {
		try { return window.localStorage.getItem(DISMISSED_KEY); } catch(e) { return null; }
	}

	function showBrief(current, newer) {
		var version = newer[0].tag_name.replace(/^v/, '');
		if(dismissedVersion() === version) { return; }
		closePanel();
		var download = assetFor(newer[0]);
		var html = '<div class="ntkUpdateShade"></div>' +
			'<div class="ntkUpdatePanel ntkUpdateBrief" role="dialog" aria-label="NTK update">' +
			'<h2>NTK ' + esc(version) + ' is available</h2>' +
			'<p class="ntkUpdateHave">You have ' + esc(current) + '.</p>' +
			'<div class="ntkUpdateButtons">' +
			(download ? '<a class="ntkUpdateDownload" href="' + esc(download) + '" target="_blank">Download</a>' : '') +
			'<a class="ntkUpdateLink ntkUpdateMore" href="#">What\'s new</a>' +
			'<button type="button" class="ntkUpdateLater">Not now</button>' +
			'</div>' +
			'</div>';
		$('body').append(html);
		var dismiss = function() {
			try { window.localStorage.setItem(DISMISSED_KEY, version); } catch(e) {}
			closePanel();
		};
		$('.ntkUpdateShade, .ntkUpdateLater, .ntkUpdateDownload').on('click', dismiss);
		$('.ntkUpdateMore').on('click', function(e) {
			e.preventDefault();
			try { window.localStorage.setItem(DISMISSED_KEY, version); } catch(err) {}
			showPanel(current, newer);
		});
		$(document).on('keydown.ntkUpdate', function(e) { if(e.key === 'Escape') { dismiss(); } });
	}

	// Fills the toolbar's version line. `releases` can be passed in (tests);
	// otherwise they're fetched from GitHub.
	function check(current, releases) {
		var $settings = $('#toolBarRegion .settings');
		var show = function(list) {
			$settings.find('.version').remove();
			var newer = newerReleases(list, current);
			if(!newer.length) {
				// A pre-release part (alpha.4, beta.1) on its own line: the
				// column is narrow, and the browser broke "v2.0.0-alpha.4"
				// at the hyphen or mid-word (Phil, 2026-12-19).
				var dash = String(current).indexOf('-');
				$settings.append('<div class="version">v' + (dash === -1 ? esc(current) :
					esc(current.slice(0, dash)) + '<br><span class="versionPre">' + esc(current.slice(dash + 1)) + '</span>') + '</div>');
				return;
			}
			var $line = $('<div class="version"><a href="#" title="NTK ' + esc(newer[0].tag_name.replace(/^v/, '')) + ' is available (you have ' + esc(current) + '). Click to see what\'s new.">UPDATE</a></div>');
			$line.find('a').on('click', function(e) {
				e.preventDefault();
				showPanel(current, newer);
			});
			$settings.append($line);
			if(!releases) { showBrief(current, newer); }
		};
		if(releases) { show(releases); return; }
		$.ajax({url: RELEASES_URL, dataType: 'json', timeout: 10000,
			headers: {'Accept': 'application/vnd.github+json'}})
			.done(show)
			.fail(function() { show([]); });
	}

	return {check: check, compare: compare, newerReleases: newerReleases, close: closePanel, showBrief: showBrief};
});
