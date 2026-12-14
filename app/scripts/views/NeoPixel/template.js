<div class="widgetAuthoring">
    <div class="widgetTop typeIO">
        <div class="title dragHandle">
        { widget:title } <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:ins" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>

    <div class="widgetBody">
        <!-- Each input's value; drag one to set it with nothing wired in. -->
        <div class="neoProps">
            <div class="inletValue"><span class="propScrub" data-input="0" title="drag up or down to change (Shift: faster)" rv-text="widget:prop1Shown | roundedOrFragment"></span> <span rv-text="widget:prop1Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="1" title="drag up or down to change (Shift: faster)" rv-text="widget:prop2Shown | roundedOrFragment"></span> <span rv-text="widget:prop2Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="2" title="drag up or down to change (Shift: faster)" rv-text="widget:prop3Shown | roundedOrFragment"></span> <span rv-text="widget:prop3Label"></span></div>
        </div>
        <div class="neoPixelPreview" rv-class-ring="widget:previewShape | isRing">
            <div rv-each-pixelIndex="widget:pixelIndexes" class="pixel"></div>
        </div>
    </div>

    <div class="widgetRight">
        <div class=rightTab><input type="checkbox" rv-checked="widget:activeOut" /></div>
        <div class=rightTab>
            <div class="settings">
                <input type="text" rv-value="widget:pin">
            </div>
        </div>
    </div>
    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content neoPixelMore">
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
              <label class="narrowLabel wordLabel">port</label> <select class="serialPortSelect" rv-value="widget:server">
                <option value="auto">Auto-detect</option>
              </select>
            </div>
            <hr>
            <label class="narrowLabel" title="the first input on the left">input 1</label> <select class="moreParam" rv-value="widget:neoProperty1" title="what input 1 sets">
                <option value="level">level</option>
                <option value="brightness">brightness</option>
                <option value="patternSpeed">speed</option>
                <option value="hue">color</option>
            </select><br>
            <label class="narrowLabel" title="the second input on the left">input 2</label> <select class="moreParam" rv-value="widget:neoProperty2" title="what input 2 sets">
                <option value="level">level</option>
                <option value="brightness">brightness</option>
                <option value="patternSpeed">speed</option>
                <option value="hue">color</option>
            </select><br>
            <label class="narrowLabel" title="the third input on the left">input 3</label> <select class="moreParam" rv-value="widget:neoProperty3" title="what input 3 sets">
                <option value="level">level</option>
                <option value="brightness">brightness</option>
                <option value="patternSpeed">speed</option>
                <option value="hue">color</option>
            </select><br>
            <hr>
            <label class="narrowLabel">pixels</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:numPixels"><br>
            <label class="narrowLabel">format</label> <select class="moreParam" rv-value="widget:pixelFormat">
              <option value="RGB">RGB</option>
              <option value="RGBW">RGBW</option>
            </select><br>
            <hr>
            <label class="narrowLabel">mode</label> <select class="moreParam" rv-value="widget:mode">
              <option value="full">Full</option>
              <option value="chase">Chase</option>
              <option value="sparkle">Sparkle</option>
              <option value="rainbow">Rainbow</option>
              <option value="vu">VU meter</option>
            </select><br>
            <label class="narrowLabel">speed</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:speed"><br>
            <label class="narrowLabel">color</label> <input class="moreParam neoColorPicker" type="color" rv-value="widget:displayColor"><br>
            <label class="narrowLabel">brightness</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:brightness"><br>
            <hr>
            <label class="narrowLabel">preview</label> <select class="moreParam" rv-value="widget:previewShape">
              <option value="strip">Strip</option>
              <option value="ring">Ring</option>
            </select><br>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/neopixel/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
