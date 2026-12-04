<div class="settings open">
    <div class="logo"><img src="assets/images/ntk_logo.svg" alt="Netlab Toolkit"></div>
	<div class="savePatch">Save</div>
    <div class="downloadPatch">Export</div>
	<div class="loadPatch">Import</div>
    <div class="deviceButtonGroup">
        <div class="groupLabel">Device</div>
        <div class="pushPatchToDevice">Push</div>
        <div class="pullPatchFromDevice">Pull</div>
        <div class="monitorDevice">Monitor</div>
    </div>
	<div class="clearPatch">Clear</div>
	<form method="post" enctype="multipart/form-data" action="loadPatch" class="inputForm">
		<input type="file" name="images" id="patchFileUpload" style="display:none" />
	</form>
	<div class="hideWidgets">Show/Hide Widgets</div>
	<div class="fullScreen">Full Screen</div>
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
	<div class="wifiInfo">For more information about connecting to your device over WiFi, go to <a href="https://www.netlabtoolkit.org/wifi-connections/" target="_blank">https://www.netlabtoolkit.org/wifi-connections/</a></div>
	<div class="widgetsInfo">For help with each widget, go to <a href="https://www.netlabtoolkit.org/documentation/widgets/" target="_blank">https://www.netlabtoolkit.org/documentation/widgets/</a></div>
</div>
<span id="messages"></span>
</div>

<div class="menuBar open">
	<div class="openAddWidgets"><span class="text">+</span></div>
	<div class="openSettings"><span class="text">=</span></div>
</div>
