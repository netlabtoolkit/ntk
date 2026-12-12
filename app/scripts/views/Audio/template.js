<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="start" alt="trigger" title="trigger: play from the beginning when this rises past the threshold">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="out1" alt="next" title="next: pulses when the clip plays to its end" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeMedia" rv-class-ctlrunning="widget:isPlaying">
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
        <div class="widgetBodyLeft">
            <div class="inletValue"><span rv-text="widget:play | rounded">100</span> <span rv-text="widget:playText">Pause</span><span class="playToggle" rv-class-playing="widget:isPlaying" title="Play / stop"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="0" title="drag up or down to change (Shift: faster)" rv-text="widget:prop1Shown | roundedOrFragment"></span> <span rv-text="widget:prop1Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="1" title="drag up or down to change (Shift: faster)" rv-text="widget:prop2Shown | roundedOrFragment"></span> <span rv-text="widget:prop2Label"></span></div>
            <div class="inletValue"><input class="loop" type="checkbox" rv-checked="widget:loop" /> Loop</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <strong>Inputs</strong><br>
            <label>input 2</label> <select rv-value="widget:audioProperty1" title="what input 2 sets">
                <option value="volume">volume</option>
                <option value="speed">speed</option>
                <option value="time">time</option>
            </select><br>
            <label>input 3</label> <select rv-value="widget:audioProperty2" title="what input 3 sets">
                <option value="volume">volume</option>
                <option value="speed">speed</option>
                <option value="time">time</option>
            </select><br>
            <hr>
            <label>continuous</label> <input class="continuous" type="checkbox" rv-checked="widget:continuous" /><br>
            <label>threshold</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:threshold"><br>
            <label>audio file</label> <input class="srcFile" type="text" rv-value="widget:srcFile"><br>
            <div class="browseAudio">Browse&hellip;</div>
            <div class="localAudioPath" rv-show="widget:localAudioPath" rv-text="widget:localAudioPath"></div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/audio/" target="_blank">Widget help</a>
        </div>
    </div>
</div>

<% if(!server) { %>
    <audio class="audio" rv-src="widget:src">
    Your browser does not support the audio element
    </audio>
<% } %>
