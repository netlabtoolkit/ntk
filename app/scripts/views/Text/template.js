<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="inStart" alt="trigger" title="trigger: send the text out when this rises past 512 - with this wired, the text goes out only then">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="out2" alt="next" title="next: pulses just after a triggered send" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeMedia">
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
            <div class="inletValue"><span rv-text="widget:text"></span> Text</div>
            <div class="inletValue"><span class="propScrub" data-input="0" title="drag up or down to change (Shift: faster)" rv-text="widget:prop1Shown | roundedOrFragment">100</span> <span rv-text="widget:prop1Label">x</span></div>
            <div class="inletValue"><span class="propScrub" data-input="1" title="drag up or down to change (Shift: faster)" rv-text="widget:prop2Shown | roundedOrFragment">100</span> <span rv-text="widget:prop2Label">y</span></div>
            <div class="inletValue textValue" title="replaces {value} in the text"><span rv-text="widget:value"></span> Value</div>
        </div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <label class="narrowLabel wordLabel" title="the second input on the left">input 2</label> <select rv-value="widget:textProperty1" title="what the second input sets">
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="fontSize">font size</option>
                <option value="color">color</option>
                <option value="width">width</option>
                <option value="height">height</option>
            </select><br>
            <label class="narrowLabel wordLabel" title="the third input on the left">input 3</label> <select rv-value="widget:textProperty2" title="what the third input sets">
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="fontSize">font size</option>
                <option value="color">color</option>
                <option value="width">width</option>
                <option value="height">height</option>
            </select>
            <hr>
            <strong>Text Box</strong><br>
            <button class="toggleDisplay" type="button">Hide text display</button><br>
            <div class="inletValue"><input class="appendText" type="checkbox" rv-checked="widget:appendText" /> Append new text</div>
            <div class="inletValue" title="Send the text out only when the trigger port (top left) rises past 512. The box still shows changes as they happen."><input class="onlyOnTrigger" type="checkbox" rv-checked="widget:onlyOnTrigger" /> Only send on trigger</div>
            <label class="narrowLabel wordLabel">width</label> <input class="displayWidth moreParam" type="text" pattern="[0-9]*" rv-value="widget:displayWidth">
            <label class="narrowLabel">height</label> <input class="displayHeight moreParam" type="text" pattern="[0-9]*" rv-value="widget:displayHeight"><br>
            <label class="narrowLabel wordLabel">class</label> <input class="displayClass moreParam textClassField" type="text" rv-value="widget:displayClass"><br>
            <label class="narrowLabel wordLabel">opacity</label> <input class="displayOpacity moreParam" type="text" pattern="[0-9]*" rv-value="widget:opacity" title="0 (invisible) to 100"><br>
            <hr><strong>Font</strong><br>
            <label class="narrowLabel wordLabel">size</label> <input class="displayFontSize" class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:displayFontSize"><br>
            <label class="narrowLabel wordLabel">color</label> <input class="displayFontColor" class="moreParam" type="text" rv-value="widget:displayFontColor"><br>
            <div class="inletValue"><input class="displayFontItalic" type="checkbox" rv-checked="widget:displayFontItalic" /> Italic  
            <input class="displayFontBold" type="checkbox" rv-checked="widget:displayFontBold" /> Bold</div>
            <select class="displayFontFamily" rv-value='widget:displayFont'>
              <option value='Arial, Helvetica, sans-serif'>Arial</option>
              <option value='Tahoma, Geneva, sans-serif'>Tahoma</option>
              <option value='Georgia, serif'>Georgia</option>
              <option value='"Times New Roman", Times, serif'>Times</option>
              <option value='"Courier New", Courier, monospace'>Courier New</option>
            </select> 
            <hr>
            <strong>Displayed Text</strong><br>
            <div class="inletValue"><input class="renderMarkdown" type="checkbox" rv-checked="widget:renderMarkdown" /> Render Markdown</div>
            <textarea class="database" rv-value="widget:in" rows="4" cols="70"></textarea><br>
            <!-- Each brace in its own span: rivets reads {...} inside one text node as a binding. -->
            <span class="hint">Type <span>{</span>value<span>}</span> where the value inlet's latest value should go - e.g. "The room is <span>{</span>value<span>}</span> degrees. What should I wear?"</span><br>
            <button class="importText" type="button">import…</button>
            <button class="exportText" type="button">export…</button>
            <span class="fileStatus"></span>
            <div class="textStats">
                <span class="wordCount"></span>
                <span class="topWords"></span>
                <span class="topKeywords"></span>
            </div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/text/" target="_blank">Widget help</a>
        </div>
    </div>

</div>
        
<% if(!server) { %>
	<div class="detachedEl textDisplay" rv-style-opacity="widget:opacity"
        rv-positionx="widget:left"
        rv-positiony="widget:top">
        <div class="detachedDrag" title="drag to move"><span class="displayCollapse" title="minimize / expand">&#9662;</span><span class="collapsedLabel"></span></div>
        <div class="displayScroll">
            <div class="displaytext">text</div>
        </div>
	</div>
<% } %>

