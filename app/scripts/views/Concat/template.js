<div class="widgetAuthoring">
    <div class="widgetTop typeLogic">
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
            <div class="concatResult" rv-text="widget:out1"></div>
        </div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:outs" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <div class="joinRow">
                <label rv-class-unused="widget:format" title="text put between the inputs; clear it for none. Not used while a format is set">separator</label><input class="separator moreParam" type="text" rv-value="widget:separator" rv-disabled="widget:format" title="text put between the inputs; clear it for none. Not used while a format is set"><label class="decimalsLabel" rv-class-unused="widget:format" title="decimal places for numbers, 0 to 4; empty shows them as they arrive. Not used while a format is set - use &lt;1.2&gt; there">decimals</label><input class="concatDecimals moreParam" type="text" pattern="[0-9]*" rv-value="widget:decimals" rv-disabled="widget:format" title="decimal places for numbers, 0 to 4; empty shows them as they arrive. Not used while a format is set - use &lt;1.2&gt; there">
            </div>
            <label title="optional: replaces the separator join - type text with &lt;1&gt; to &lt;4&gt; where the inputs go">format</label><input class="concatFormat moreParam" type="text" rv-value="widget:format" placeholder="&lt;1&gt; &lt;2&gt;" title="optional: replaces the separator join - type text with &lt;1&gt; to &lt;4&gt; where the inputs go"><br>
            <div class="hint">&lt;1.2&gt; 2 decimals, &lt;1:2&gt; pads to 2 digits, &lt;1+&gt; adds a sign</div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/concat/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
