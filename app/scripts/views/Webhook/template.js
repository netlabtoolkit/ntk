<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="trigger" alt="trigger" title="trigger: send the webhook when this rises past the threshold">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="done" alt="next" title="next: pulses once the webhook has been sent" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeNetwork" rv-class-ctlrunning="widget:sending">
        <div class="title dragHandle">
        { widget:title } <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:bodyIns" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>

    <div class="widgetBody">
        <div class="widgetBodyLeft">
            <div class="inletValue"><span rv-text="widget:in1 | rounded">0</span> &lt;1&gt;</div>
            <div class="inletValue"><span rv-text="widget:in2 | rounded">0</span> &lt;2&gt;</div>
            <div class="inletValue"><span rv-text="widget:in3 | rounded">0</span> &lt;3&gt;</div>
            <div class="inletValue"><span rv-text="widget:displayText"></span></div>
        </div>
    </div>

    <div class="widgetRight">
        <div class=rightTab><input class="sendToCloud" type="checkbox" rv-checked="widget:sendToCloud" /></div>
    </div>


    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <label>threshold</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:threshold"><br>
            <label for="send">min time</label> <input class="moreParam" name="send" type="text" rv-value="widget:minPeriod"><br>
            <hr>
            Webhook: input url with &lt;1&gt;, &lt;2&gt;, or &lt;3&gt; for those inputs<br>
            <label>template</label> <input class="url" type="text" placeholder="https://maker.ifttt.com/trigger/send text/with/key/YOURKEY?value1=&lt;1&gt;" rv-value="widget:urlTemplate"><br>
            <label>output</label> <span rv-text="widget:urlComputed">

            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/webhook/" target="_blank">Widget help</a>
        </div>
    </div>
</div>