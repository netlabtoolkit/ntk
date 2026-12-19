<div class="widgetAuthoring">
    <div class="widgetTop typeIO">
        <div class="title dragHandle">
            {widget:title} <div class="remove">×</div>
        </div>
    </div>
    <div class="widgetLeft">
        <div class="leftTab"><input type="checkbox" rv-checked="widget:active" /></div>
    </div>

    <div class="widgetBody">
        <select class="sensorSelect" rv-title="widget:deviceId"></select>
        <div class="groveStatus">
            <div class="statusDot"
                rv-class-groveidle="widget:sensorStatus | isGroveStatus idle"
                rv-class-grovewaiting="widget:sensorStatus | isGroveStatus waiting"
                rv-class-groveok="widget:sensorStatus | isGroveStatus ok"
                rv-class-groveerror="widget:sensorStatus | isGroveStatus error"></div>
            <span class="statusText" rv-text="widget:sensorStatus"></span>
        </div>
        <!-- One reading: a dial; two or three: bars (in readingReadout).
             Turn or drag them to fake a reading. -->
        <div class="groveDial" rv-class-visible="widget:displayMode | isGroveStatus dial" title="Turn to try a reading without the sensor">
            <div class="dialValue dialIn" rv-text="widget:dialInText"></div>
            <div class="dialValue" rv-text="widget:dialText"></div>
            <input type="text" class="groveKnob" value="0"/>
        </div>
        <div class="outletLabels" rv-html="widget:readingReadout" rv-title="widget:readingTitle"></div>

        <div class="options">
              <ul>
                <li title="invert" class='invert' rv-class-active="widget:invert">inv</li>
                <li title="smoothing" class="smoothing" rv-class-active="widget:smoothing">smo</li>
                <li title="easing" class="easing" rv-class-active="widget:easing">eas</li>
              </ul>
        </div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:outs" rv-title="outlet.title" rv-data-field="outlet.to"><div class="dot">&middot;</div></div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <label class="narrowLabel wordLabel">Device</label> <select type="text" rv-value="widget:deviceType">
                <option selected value="ArduinoUno">Serial</option>
                <option selected value="network">Network</option>
            </select><br>
            <div class="deviceIp" rv-class-networkmode="widget:deviceType | isNetworkDeviceType">
                <label class="narrowLabel wordLabel">ip</label> <input class="address" type="text" pattern="[0-9]*" rv-value="widget:server">
            </div>
            <div class="devicePort" rv-class-networkmode="widget:deviceType | isNetworkDeviceType">
                <label class="narrowLabel wordLabel">port</label> <input class="port" type="text" pattern="[0-9]*" rv-value="widget:port">
            </div>
            <div class="serialPortPicker" rv-class-networkmode="widget:deviceType | isNetworkDeviceType">
                <span class="noSerialMessage">Doesn't support serial</span>
            </div>
            <div class="pinField" rv-class-visible="widget:needsPin">
                <label class="narrowLabel wordLabel">pin</label> <input class="pinInput" type="text" pattern="[A-Za-z0-9]*" rv-value="widget:pin" placeholder="D7">
            </div>
            <div class="modeField" rv-class-visible="widget:needsMode">
                <label class="narrowLabel wordLabel">mode</label> <select class="modeSelect"></select>
            </div>
            <hr>
            input range<br>
            <label class="narrowLabel wordLabel">min</label> <input class="moreParam" type="text" pattern="[0-9\-]*" rv-value="widget:inputFloor">
            <label class="narrowLabel">max</label> <input class="moreParam" type="text" pattern="[0-9\-]*" rv-value="widget:inputCeiling"><br>
            output range<br>
            <label class="narrowLabel wordLabel">min</label> <input class="moreParam" type="text" pattern="[0-9\-]*" rv-value="widget:outputFloor">
            <label class="narrowLabel">max</label> <input class="moreParam" type="text" pattern="[0-9\-]*" rv-value="widget:outputCeiling"><br>
            <label class="narrowLabel wordLabel">ease</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:easingAmount"><br>
            <label class="narrowLabel wordLabel">smooth</label> <input class='smoothingAmount moreParam' type="text" pattern="[0-9]*" rv-value="widget:smoothingAmount">
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/grovein/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
