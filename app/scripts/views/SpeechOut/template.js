<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="in1" alt="trigger" title="trigger: speak when this rises past the threshold">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="out1" alt="next" title="next: pulses when speaking ends" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeAI" rv-class-ctlrunning="widget:speaking">
        <div class="title dragHandle">
            {widget:title} <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:bodyIns" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>

    <div class="widgetBody">
        <div class="muteToggle" rv-class-muted="widget:muted" title="mute: show the text without speaking it (next still pulses)"><span rv-hide="widget:muted">&#128264;</span><span rv-show="widget:muted">&#128263;</span></div>
        <div class="playButton" rv-class-speaking="widget:speaking" title="Play / stop"></div>
        <div class="speechTranscript" rv-text="widget:in2" rv-title="widget:in2"></div>
        <div class="speechProps">
            <div class="inletValue"><span class="propScrub" data-input="0" title="drag up or down to change (Shift: faster)" rv-text="widget:prop1Shown | roundedOrFragment"></span> <span rv-text="widget:prop1Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="1" title="drag up or down to change (Shift: faster)" rv-text="widget:prop2Shown | roundedOrFragment"></span> <span rv-text="widget:prop2Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="2" title="drag up or down to change (Shift: faster)" rv-text="widget:prop3Shown | roundedOrFragment"></span> <span rv-text="widget:prop3Label"></span></div>
        </div>
        <div class="speechError" rv-show="widget:statusText" rv-text="widget:statusText"></div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content speechOutMore">
            <label>input 2</label> <select rv-value="widget:speechProperty1" title="what input 2 sets">
                <option value="rate">rate</option>
                <option value="pitch">pitch</option>
                <option value="volume">volume</option>
            </select><br>
            <label>input 3</label> <select rv-value="widget:speechProperty2" title="what input 3 sets">
                <option value="rate">rate</option>
                <option value="pitch">pitch</option>
                <option value="volume">volume</option>
            </select><br>
            <label>input 4</label> <select rv-value="widget:speechProperty3" title="what input 4 sets">
                <option value="rate">rate</option>
                <option value="pitch">pitch</option>
                <option value="volume">volume</option>
            </select>
            <hr>
            <label>voice</label> <span class="ttsEngine" rv-text="widget:engine" title="the speech engine in use"></span><br>
            <select class="voice"></select>
            <label>rate</label>
            <input class="rate" type="range" min="0" max="1" step="0.05" rv-value="widget:rate"><br>
            <label>pitch</label>
            <input class="rate" type="range" min="0.5" max="2" step="0.05" rv-value="widget:pitch"><br>
            <label>volume</label>
            <input class="rate" type="range" min="0" max="100" step="1" rv-value="widget:volume"><br>
            <label class="wide-label">threshold</label>
            <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:threshold"><br>
            <label class="checkRow"><input type="checkbox" rv-checked="widget:autoPlay" /> autoplay when trigger isn't wired</label>
            <label class="checkRow"><input type="checkbox" rv-checked="widget:autoCancel" /> autocancel when trigger goes low</label>
            <label>text</label>
            <textarea class="database" rv-value="widget:in2" rows="3" cols="70"></textarea>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/speechout/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
