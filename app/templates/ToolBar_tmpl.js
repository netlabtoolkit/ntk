<div class="settings open">
    <div class="logo"><img src="assets/images/ntk_logo.svg" alt="Netlab Toolkit"></div>
    <div class="toolGroup patchGroup">
        <div class="groupLabel">Patch</div>
        <div class="savePatch" title="Save the patch, so it opens next time (Cmd+S)">Save</div>
        <div class="downloadPatch" title="Save the patch to a file, to keep or share (Cmd+E)">Export</div>
        <div class="loadPatch" title="Open a patch file, replacing this one (Cmd+O)">Import</div>
        <div class="clearPatch" title="Remove every widget and start an empty patch">Clear</div>
    </div>
	<form method="post" enctype="multipart/form-data" action="loadPatch" class="inputForm">
		<input type="file" name="images" id="patchFileUpload" style="display:none" />
	</form>
    <div class="toolGroup deviceButtonGroup">
        <div class="groupLabel">Device</div>
        <div class="pushPatchToDevice" title="Send the patch to the board, to run there without the computer">Push</div>
        <div class="pullPatchFromDevice" title="Replace the canvas with the patch saved on the board">Pull</div>
        <div class="monitorDevice" title="Watch a patch running on the board: its values show in the widgets">Monitor</div>
        <div class="showPinouts" title="Board pinout diagrams">Pinouts</div>
    </div>
    <div class="toolGroup viewGroup">
        <div class="groupLabel">View</div>
        <div class="hideWidgets" title="Hide the widgets and cables, leaving the display boxes (Text, Image, Video...), or show them again">Show/Hide Widgets</div>
        <div class="fullScreen" title="Fill the screen with NTK, or go back to a window">Full Screen</div>
    </div>
</div>

<div class="addWidgets open">
<h1>Add Widgets</h1>
<div class="defaultDevice">
	<label class="narrowLabel">Device</label>
	<select class="defaultDeviceType">
		<option value="ArduinoUno">Serial</option>
		<option value="network">Network</option>
	</select>
	<div class="defaultDeviceIp">
		<label class="narrowLabel">ip</label>
		<input class="defaultDeviceAddress" type="text">
	</div>
	<div class="defaultDevicePort">
		<label class="narrowLabel">port</label>
		<input class="defaultDevicePortInput" type="text" pattern="[0-9]*">
	</div>
	<div class="defaultDeviceApply">
		<div class="applyDeviceToWidgets" title="Change every board widget already on the canvas to this ip and port">Set widgets to this ip</div>
	</div>
	<div class="defaultDeviceSerialPortPicker">
		<label class="narrowLabel">port</label>
		<select class="defaultSerialPortSelect">
			<option value="auto">Auto-detect</option>
		</select>
	</div>
</div>
<div class="deviceStatusBar">
	<div class="deviceStatusLine"><span class="deviceStatusLabel">DEVICE STATUS:</span> <span class="deviceStatusValue"></span></div>
	<div class="deviceStatusExplanation"></div>
</div>
<div class="networkInfo">
	<div class="wifiInfo"><a href="https://www.netlabtoolkit.org/wifi-connections/" target="_blank">Help connecting over WiFi</a></div>
</div>
<span id="messages"></span>
</div>

<div class="menuBar open">
	<div class="showOverview" title="Back to the overview: scroll to the top-left widget"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg></div>
	<div class="toggleZoom" title="Zoom out to the whole patch (Cmd+-)"><svg class="zoomOutIcon" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M7.5 10.5h6"/></svg><svg class="zoomInIcon" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M7.5 10.5h6M10.5 7.5v6"/></svg></div>
	<div class="toggleStage" title="Hide the display boxes (Text, Image, Video...)"><svg class="eyeOpen" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eyeClosed" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg></div>
	<div class="openAddWidgets" title="Show or hide the Add Widgets panel"><span class="text">+</span></div>
	<div class="openSettings" title="Show or hide the toolbar (Patch, Device, View)"><span class="text">=</span></div>
</div>
