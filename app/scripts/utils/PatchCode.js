/**
 * PatchCode - code that came from outside this NTK (plans/patch-code-
 * warning.md, option 2, decided by Phil 2026-12-30).
 *
 * A patch, macro or paste that comes from somewhere else opens with its
 * Code widgets paused: they don't run until the user clicks Run code in
 * the bar this module shows at the top of the window. The paused state
 * (`codePaused` on the widget) is saved with the patch, so quitting and
 * reopening doesn't turn the code on.
 *
 * Checked: Import (ToolBar.loadPatch, before the upload - the server
 * saves an imported patch straight away), Import Macro and a bundled
 * macro (Patcher.insertMacroText), Pull from a board
 * (Patcher.onPullPatchResult), and Paste of widgets not copied in this
 * NTK session (Patcher.clipboardAction). Not checked: your own patch at
 * startup, Undo, Duplicate, Option-drag and the bundled example patches.
 *
 * The HTML widget isn't paused: it's cleaned instead (utils/CleanHtml.js).
 */
define([], function() {
	'use strict';

	// The Code widget's starting code (Code.js uses this too). A Code
	// widget that still has it, or nothing, has nothing of anyone else's
	// to run, so it isn't paused.
	var DEFAULT_CODE = '// Enter your Javascript here to process inputs and return the outputs\n' +
		'// The four input values are in an array called "ins" as\n' +
		'// ins.in1, ins.in2, ins.in3, ins.in4\n' +
		'//\n' +
		'// The four output values are returned as an array with four elements\n' +
		'//\n' +
		'var out1 = ins.in1 + ins.in2;\n' +
		'var out2 = ins.in2;\n' +
		'var out3 = ins.in3;\n' +
		'var out4 = ins.in4;\n' +
		'\n' +
		'return [ out1, out2, out3, out4 ];';

	function hasOwnCode(widget) {
		if(!widget || widget.typeID !== 'Code') { return false; }
		var code = typeof widget.filter === 'string' ? widget.filter.trim() : '';
		return code !== '' && code !== DEFAULT_CODE.trim();
	}

	// Every widget list in a patch, a macro file or a clipboard snapshot:
	// macros' widgets are in the same list as the rest (each says which
	// macro it's in), and a standalone export keeps its patch in ntkPatch.
	function widgetLists(patch) {
		var lists = [];
		if(!patch || typeof patch !== 'object') { return lists; }
		if(Array.isArray(patch.widgets)) { lists.push(patch.widgets); }
		if(patch.ntkPatch && Array.isArray(patch.ntkPatch.widgets)) { lists.push(patch.ntkPatch.widgets); }
		return lists;
	}

	var PatchCode = {
		DEFAULT_CODE: DEFAULT_CODE,

		/**
		 * pause - marks every Code widget with code of its own in a patch
		 * object as paused (changed in place).
		 *
		 * @param {object} patch a patch, macro file or clipboard snapshot
		 * @return {number} how many Code widgets were paused
		 */
		pause: function(patch) {
			var count = 0;
			widgetLists(patch).forEach(function(widgets) {
				widgets.forEach(function(w) {
					if(hasOwnCode(w)) {
						w.codePaused = true;
						count++;
					}
				});
			});
			return count;
		},

		/**
		 * pauseText - pause() for a patch as text: returns the text with
		 * the code paused, or the text unchanged if it isn't a patch or
		 * has no code.
		 */
		pauseText: function(text) {
			var patch;
			try { patch = JSON.parse(text); } catch(e) { return {text: text, count: 0}; }
			var count = PatchCode.pause(patch);
			return {text: count ? JSON.stringify(patch) : text, count: count};
		},

		pausedViews: function() {
			var controller = window.app && window.app.Patcher && window.app.Patcher.Controller;
			var widgets = (controller && controller.widgets) || [];
			return widgets.filter(function(v) {
				return v && v.model && v.model.get('typeID') === 'Code' && v.model.get('codePaused') === true;
			});
		},

		/**
		 * runAll - the bar's Run code button: every paused Code widget
		 * runs from now on.
		 */
		runAll: function() {
			PatchCode.pausedViews().forEach(function(v) {
				v.model.set('codePaused', false);
			});
			PatchCode.updateBar();
		},

		/**
		 * updateBar - shows the bar while any Code widget is paused, and
		 * hides it when none is. Code.js calls it whenever a widget's
		 * paused state changes or the widget goes.
		 */
		updateBar: function() {
			// After the change that called this has settled (a removed
			// widget leaves the list a moment later).
			clearTimeout(PatchCode._barTimer);
			PatchCode._barTimer = setTimeout(function() {
				var count = PatchCode.pausedViews().length;
				var bar = document.querySelector('.patchCodeBar');
				if(!count) {
					if(bar) { bar.classList.remove('shown'); }
					return;
				}
				if(!bar) {
					bar = document.createElement('div');
					bar.className = 'patchCodeBar';
					bar.setAttribute('role', 'alert');
					var text = document.createElement('span');
					text.className = 'patchCodeText';
					var button = document.createElement('button');
					button.className = 'patchCodeRun';
					button.textContent = 'Run code';
					button.addEventListener('click', PatchCode.runAll);
					var help = document.createElement('a');
					help.href = 'https://www.netlabtoolkit.org/documentation/widgets/code/';
					help.target = '_blank';
					help.textContent = 'Why?';
					bar.appendChild(text);
					bar.appendChild(button);
					bar.appendChild(help);
					document.body.appendChild(bar);
				}
				bar.querySelector('.patchCodeText').textContent =
					'This patch came from somewhere else. ' + count + (count === 1 ? ' Code widget is' : ' Code widgets are') +
					' paused - look at the code first, and run it only if you trust who made it.';
				bar.classList.add('shown');
			}, 0);
		},
	};

	return PatchCode;
});
