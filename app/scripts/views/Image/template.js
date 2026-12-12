<div class="widgetAuthoring">
    <div class="widgetTop typeMedia">
        <div class="title dragHandle">
        {widget:title} <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:ins" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>
    <div class="widgetBody">
        <div class="widgetBodyLeft">
            <div class="inletValue"><span class="propScrub" data-input="0" title="drag up or down to change (Shift: faster)" rv-text="widget:prop1Shown | roundedOrFragment"></span> <span rv-text="widget:prop1Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="1" title="drag up or down to change (Shift: faster)" rv-text="widget:prop2Shown | roundedOrFragment"></span> <span rv-text="widget:prop2Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="2" title="drag up or down to change (Shift: faster)" rv-text="widget:prop3Shown | roundedOrFragment"></span> <span rv-text="widget:prop3Label"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="3" title="drag up or down to change (Shift: faster)" rv-text="widget:prop4Shown | roundedOrFragment"></span> <span rv-text="widget:prop4Label"></span></div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <strong>Inputs</strong><br>
            <label class="narrowLabel wordLabel">input 1</label> <select rv-value="widget:imageProperty1" title="what input 1 sets">
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="scale">scale</option>
                <option value="rotation">rotation</option>
            </select><br>
            <label class="narrowLabel wordLabel">input 2</label> <select rv-value="widget:imageProperty2" title="what input 2 sets">
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="scale">scale</option>
                <option value="rotation">rotation</option>
            </select><br>
            <label class="narrowLabel wordLabel">input 3</label> <select rv-value="widget:imageProperty3" title="what input 3 sets">
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="scale">scale</option>
                <option value="rotation">rotation</option>
            </select><br>
            <label class="narrowLabel wordLabel">input 4</label> <select rv-value="widget:imageProperty4" title="what input 4 sets">
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="scale">scale</option>
                <option value="rotation">rotation</option>
            </select><br>
            <hr>
            <label class="narrowLabel wordLabel" title="the picture's width in pixels">scale</label> <input class="displayWidth moreParam" type="text" pattern="[0-9]*" rv-value="widget:displayWidth"><br>
            <label class="narrowLabel wordLabel">rotation</label> <input class="rotation moreParam" type="text" rv-value="widget:rotation" title="degrees clockwise"><br>
            <label>image file</label> <input class="srcFile" type="text" rv-value="widget:srcFile"><br>
            <div class="browseImage">Browse&hellip;</div>
            <div class="localImagePath" rv-show="widget:localImagePath" rv-text="widget:localImagePath"></div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/image/" target="_blank">Widget help</a>
        </div>
    </div>
</div>

<% if(!server) { %>
    <img class="detachedEl" rv-style-opacity="widget:opacity"
        rv-positionx="widget:left"
        rv-positiony="widget:top"
        class="element" rv-src="widget:src"/>
<% } %>
