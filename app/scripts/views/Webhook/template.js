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
            <div class="inletValue"><span rv-text="widget:in1 | roundedOrFragment">0</span> &lt;1&gt;</div>
            <div class="inletValue"><span rv-text="widget:in2 | roundedOrFragment">0</span> &lt;2&gt;</div>
            <div class="inletValue"><span rv-text="widget:in3 | roundedOrFragment">0</span> &lt;3&gt;</div>
            <div class="inletValue webhookStatus" rv-class-webhookactive="widget:statusActive" rv-class-webhookstale="widget:replyStale"><span rv-text="widget:displayText"></span></div>
        </div>
    </div>

    <div class="widgetRight">
        <div class=rightTab><input class="sendToCloud" type="checkbox" rv-checked="widget:sendToCloud" /></div>
        <div class='outlets'>
            <div class="outlet" data-field="reply" title="reply: the address's answer, or the reply field's value">&middot;</div>
        </div>
    </div>


    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content webhookMore">
            <label>threshold</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:threshold"><br>
            <label for="send">min time</label> <input class="moreParam" name="send" type="text" rv-value="widget:minPeriod" title="the shortest time between two calls, in ms"><br>
            <label class="webhookCheck" title="call the address when one of the inputs &lt;1&gt; &lt;2&gt; &lt;3&gt; changes, once they have settled"><input type="checkbox" rv-checked="widget:sendOnChange"> send on change</label>
            <span class="webhookSettle">settle <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:settleTime" rv-enabled="widget:sendOnChange" title="how long the inputs must stay the same before the address is called, in ms"> ms</span><br>
            <hr>
            Webhook: input url with &lt;1&gt;, &lt;2&gt;, or &lt;3&gt; for those inputs<br>
            <label>template</label> <textarea class="url" rows="3" spellcheck="false" placeholder="https://maker.ifttt.com/trigger/send text/with/key/YOURKEY?value1=&lt;1&gt;" rv-value="widget:urlTemplate"></textarea><br>
            <label>output</label> <div class="urlOutput" rv-text="widget:urlComputed"></div>
            <label title="the reply's field to send out reply, e.g. was_on or aenergy.total; empty sends the whole reply">reply field</label> <input class="replyField" type="text" placeholder="the whole reply" spellcheck="false" rv-value="widget:replyField"><br>
            <label>reply</label> <div class="urlOutput replyOutput" rv-text="widget:replyText"></div>
            <label title="when the reply outlet's value arrived">from</label> <div class="urlOutput replyAge" rv-text="widget:replyAgeText"></div>

            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/webhook/" target="_blank">Widget help</a>
        </div>
    </div>
</div>