<div class="widgetAuthoring">
    <div class="widgetTop typeUI">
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
            <div class="inletValue"><span class="propScrub" data-input="0" title="drag up or down to change (Shift: faster)" rv-text="widget:in | roundedOrFragment"></span> .<span rv-text="widget:inputElementClass"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="1" title="drag up or down to change (Shift: faster)" rv-text="widget:in2 | roundedOrFragment"></span> .<span rv-text="widget:inputElementClass2"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="2" title="drag up or down to change (Shift: faster)" rv-text="widget:in3 | roundedOrFragment"></span> .<span rv-text="widget:inputElementClass3"></span></div>
            <div class="inletValue"><span class="propScrub" data-input="3" title="drag up or down to change (Shift: faster)" rv-text="widget:in4 | roundedOrFragment"></span> .<span rv-text="widget:inputElementClass4"></span></div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <div class="htmlInput">
            <label class="htmlInLabel"><b>in 1</b> class</label><input type="text" rv-value="widget:inputElementClass"><br>
            <label class="htmlInLabel">property</label><select rv-value="widget:inputProperty">
                <option value="width">width</option>
                <option value="height">height</option>
                <option value="scale">scale</option>
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="bgcolor">bgcolor</option>
                <option value="text">text</option>
                <option value="html">html</option>
            </select></div>
            <div class="htmlInput">
            <label class="htmlInLabel"><b>in 2</b> class</label><input type="text" rv-value="widget:inputElementClass2"><br>
            <label class="htmlInLabel">property</label><select rv-value="widget:inputProperty2">
                <option value="width">width</option>
                <option value="height">height</option>
                <option value="scale">scale</option>
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="bgcolor">bgcolor</option>
                <option value="text">text</option>
                <option value="html">html</option>
            </select></div>
            <div class="htmlInput">
            <label class="htmlInLabel"><b>in 3</b> class</label><input type="text" rv-value="widget:inputElementClass3"><br>
            <label class="htmlInLabel">property</label><select rv-value="widget:inputProperty3">
                <option value="width">width</option>
                <option value="height">height</option>
                <option value="scale">scale</option>
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="bgcolor">bgcolor</option>
                <option value="text">text</option>
                <option value="html">html</option>
            </select></div>
            <div class="htmlInput">
            <label class="htmlInLabel"><b>in 4</b> class</label><input type="text" rv-value="widget:inputElementClass4"><br>
            <label class="htmlInLabel">property</label><select rv-value="widget:inputProperty4">
                <option value="width">width</option>
                <option value="height">height</option>
                <option value="scale">scale</option>
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="opacity">opacity</option>
                <option value="bgcolor">bgcolor</option>
                <option value="text">text</option>
                <option value="html">html</option>
            </select></div>
            HTML <span class="htmlNote">(inside a span of class displayhtml)</span><br>
            <textarea class="userHtml" rv-value="widget:userHtml" rows="6" cols="70"></textarea><br>
            CSS<br>
            <textarea class="userCss" rv-value="widget:userCss" rows="6" cols="70"></textarea>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/html/" target="_blank">Widget help</a>
        </div>
    </div>

</div>
        
<% if(!server) { %>
	<div class="detachedEl" rv-style-opacity="widget:opacity"
        rv-positionx="widget:left"
        rv-positiony="widget:top">
        <style rv-html="widget:userCss"></style>
        <span class="displayhtml" rv-html="widget:userHtml | cleanHtml">text</span>
	</div>
<% } %>

