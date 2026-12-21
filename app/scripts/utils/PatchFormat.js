/**
 * PatchFormat - the patch-file format number (plans/versioning.md,
 * "Three version numbers not one"; built 2026-12-21).
 *
 * Every patch NTK writes - Save, Export, Push, a macro file - carries
 * `format` (an integer) and `ntkVersion` (the NTK that wrote it, for
 * diagnosis only). `format` goes up only when an older NTK can't read
 * the patch correctly; a patch with no `format` is format 1. Opening a
 * patch with a higher format than this NTK knows says so, instead of
 * loading it half right. The board's standalone interpreter checks the
 * same number (PATCH_FORMAT in standalone_interpreter.py) - keep the
 * two in step.
 */
define([], function() {
	'use strict';

	var FORMAT = 1;

	return {
		FORMAT: FORMAT,

		/**
		 * stamp - adds format and ntkVersion to a patch object (changed
		 * in place, and returned).
		 */
		stamp: function(patch) {
			if(patch && typeof patch === 'object') {
				patch.format = FORMAT;
				var version = window.app && window.app.version;
				if(version) { patch.ntkVersion = version; }
			}
			return patch;
		},

		/**
		 * tooNew - a message when the patch needs a newer NTK, or null
		 * when this NTK can open it.
		 */
		tooNew: function(patch) {
			var format = patch && parseInt(patch.format, 10);
			if(!format || format <= FORMAT) { return null; }
			return 'This patch was made with a newer NTK' +
				(patch.ntkVersion ? ' (' + patch.ntkVersion + ')' : '') +
				'. Update NTK to open it.';
		},
	};
});
