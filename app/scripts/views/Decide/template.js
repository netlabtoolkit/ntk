<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="inTrigger" alt="trigger" title="trigger: decide on the current text when this rises past the trigger threshold">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="out5" alt="next" title="next: pulses when the answers arrive" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeAI" rv-class-ctlrunning="widget:busy">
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
        <input class="decideText" type="text" data-field="in" rv-value="widget:in" spellcheck="false" placeholder="type to test…" title="The text to decide on: type here to try the questions, or wire text into the inlet (e.g. from SpeechIn)">
        <div class="decideAnswers">
            <div class="decideLine" rv-class-low="widget:low1" rv-class-held="widget:held1" rv-title="widget:tip1"><div class="decideBar" rv-decidebar="widget:conf1"></div><span rv-text="widget:line1"></span></div>
            <div class="decideLine" rv-class-low="widget:low2" rv-class-held="widget:held2" rv-title="widget:tip2"><div class="decideBar" rv-decidebar="widget:conf2"></div><span rv-text="widget:line2"></span></div>
            <div class="decideLine" rv-class-low="widget:low3" rv-class-held="widget:held3" rv-title="widget:tip3"><div class="decideBar" rv-decidebar="widget:conf3"></div><span rv-text="widget:line3"></span></div>
            <div class="decideLine" rv-class-low="widget:low4" rv-class-held="widget:held4" rv-title="widget:tip4"><div class="decideBar" rv-decidebar="widget:conf4"></div><span rv-text="widget:line4"></span></div>
        </div>
        <div class="decideFoot">
            <button type="button" class="decideButton" rv-class-busy="widget:busy" title="Decide on the text now">decide</button>
            <span class="decideStatus" rv-class-error="widget:hasError" rv-text="widget:statusText" rv-title="widget:statusTitle"></span>
        </div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content" rv-class-decidewide="widget:wide">
            <div class="decideHeading"><span class="decideStep">1</span> describe it, and an AI writes the questions and test phrases
                <select class="decideExamples" title="Example descriptions: shows the one in the box. Pick one to put it in the box, to generate from or edit.">
                    <option value="">examples</option>
                    <option value="lamp">lamp</option>
                    <option value="doorbell">video doorbell</option>
                    <option value="mood">mood</option>
                    <option value="pet">robot pet</option>
                </select>
            </div>
            <textarea class="decideRequest" rows="3" rv-value="widget:request" placeholder="describe what Decide should listen for"></textarea>
            <div class="decideGenRow"><label class="decideWritesWith" title="The AI that writes the questions - only while you build the patch, never while it runs">writes with</label> <select class="decideGenProvider" rv-value="widget:genProvider" title="Which AI writes the questions - only while you build the patch, never while it runs">
                    <option value="ollama">Ollama</option>
                    <option value="anthropic">Anthropic</option>
                    <option value="greenpt">GreenPT</option>
                </select>
                <input class="decideGenModel" type="text" spellcheck="false" rv-value="widget:genModel" title="The model that writes the questions"><datalist class="decideGenModelList"></datalist></div>
            <div class="decideGenRow"><button type="button" class="decideGenerate" rv-class-busy="widget:genBusy" title="An AI writes the questions (one per outlet) and some phrases to test them with - nothing else: the questions box is all Decide uses. You'll see them before they replace anything.">AI generate</button></div>
            <div class="decideGenNote">An AI writes the questions (one per outlet) and some phrases to test them with. Nothing else: the questions box is all Decide uses.</div>
            <div class="decideGenStatus" rv-class-error="widget:genError"><span rv-text="widget:genStatus"></span> <a class="decideSetupKey" href="#" rv-show="widget:genNeedsKey">set up key</a></div>
            <div class="decidePreview" rv-show="widget:hasPreview">
                <div class="decideHeading">new questions</div>
                <pre class="decidePreviewScript" rv-text="widget:previewScript"></pre>
                <ul class="decidePreviewNotes">
                    <li rv-each-note="widget:previewNotes" rv-text="note"></li>
                </ul>
                <button type="button" class="decideUse" title="Replace the questions and test phrases with these">use this</button>
                <button type="button" class="decideKeep" title="Keep the questions you have">keep mine</button>
            </div>
            <hr>
            <label class="wide-label decideHeading"><span class="decideStep">2</span> questions</label> <button type="button" class="decideWiden" title="Make the panel wider, for long question lines - click again for the normal width"><span rv-hide="widget:wide">wider</span><span rv-show="widget:wide">narrower</span></button>
            <div class="decideEditor">
                <div class="decideGutter" aria-hidden="true"></div>
                <textarea class="decideScript" rows="3" spellcheck="false" rv-value="widget:script" title="One question per outlet, in order. Changes apply as soon as you stop typing, once there are no mistakes."></textarea>
            </div>
            <ul class="decideErrors">
                <li rv-each-err="widget:scriptErrors" rv-text="err" title="Click to go to this line"></li>
            </ul>
            <div class="decideHint">
                <code>name: choice a | b | none=desc</code><br>
                <code>name: yes/no The question?</code><br>
                <code>name: score low &lt; mid &lt; high</code><br>
                then the question on an indented line
            </div>
            <details class="decideTests decideFold">
                <summary title="Example phrases to check the questions with - folded until you need them"><span class="decideStep">3</span> test phrases <span class="decideTestSummary" rv-text="widget:testSummary"></span></summary>
                <button type="button" class="decideTestAll" rv-show="widget:hasTests" rv-class-busy="widget:testing" title="Decide on every phrase (the outlets don't change) and mark each one that comes out as intended">test all</button>
                <ul>
                    <li rv-each-test="widget:tests" rv-data-index="test.index" rv-class-pass="test.pass" rv-class-fail="test.fail" rv-title="test.detail"><span class="decideMark" rv-text="test.mark"></span><span rv-text="test.phrase"></span> <span class="decideIntended" rv-text="test.intended"></span><span class="decideGot" rv-text="test.got"></span> <a href="#" class="decideKeepTest" rv-show="test.canKeep" title="These answers are right: keep them as what this phrase should give, so test all checks it from now on">keep</a> <a href="#" class="decideRemoveTest" title="Remove this phrase">×</a></li>
                </ul>
                <div class="decideAddTest">
                    <input class="decideNewTest" type="text" spellcheck="false" placeholder="add a phrase to test…" title="Type something someone might say and press Enter (or add). Decide tries it and shows the answers; click keep if they're right.">
                    <button type="button" class="decideAddTestButton" title="Add this phrase and try it">add</button>
                </div>
            </details>
            <hr>
            <details class="decideSettings decideFold">
                <summary title="The decision model and how Decide uses its answers - the defaults suit most patches">settings <span class="decideSettingsModel">decides with <span rv-text="widget:model"></span></span></summary>
                <div class="decideRow"><label>decides with</label><span><input class="decideModel" type="text" list="" spellcheck="false" rv-value="widget:model" title="An Ollama decision model. tev1:4b is quick and fits a 16 GB Mac; nimble is more accurate but needs about 18 GB of memory; kev:4b-mlx-bf16 is faster but weaker on score questions."><datalist class="decideModelList"></datalist></span></div>
                <div class="decideRow"><label>address</label><span><input class="decideBaseURL" type="text" spellcheck="false" rv-value="widget:baseURL" title="Where Ollama runs - this Mac (http://localhost:11434) or another computer on the network"></span></div>
                <div class="decideRow"><label>confidence</label><span><input class="moreParam" type="text" rv-value="widget:threshold" title="0 to 1. A choice (or a yes/no sending 0 or 1023) less sure than this doesn't change its outlet, so outputs don't flicker on unclear text. 0.5 held back almost every wrong answer in testing. Yes/no probabilities and scores always update."></span></div>
                <div class="decideRow"><label>when unsure</label><span><select class="decideUnsure" rv-value="widget:unsure" title="What a choice outlet (or a yes/no sending 0 or 1023) does when its answer is below the confidence. Keep: stays as it was - for commands, so unclear speech doesn't switch things off. Send none: sends none (or 0) - for outlets that show what's happening now, so they don't go stale.">
                <option value="keep">keep the last answer</option>
                <option value="none">send none</option>
            </select></span></div>
                <div class="decideRow"><label></label><span><label class="decideCheck"><input type="checkbox" rv-checked="widget:gate" title="When the first question is a choice and it answers none, the other outlets keep their values - so off-topic talk doesn't move a yes/no or a score"> hold the others when the first answers none</label></span></div>
                <div class="decideRow"><label></label><span><label class="decideCheck"><input type="checkbox" rv-checked="widget:autoDecide" title="Decide whenever the text changes, once it has been still for the pause below. Off: only the decide button. With something wired to trigger, only trigger decides."> decide when the text changes, when trigger isn't wired</label></span></div>
                <div class="decideRow"><label>pause (ms)</label><span><input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:pause" title="How long the text must stay unchanged before deciding, so a sentence still arriving word by word isn't decided on every word"></span></div>
                <div class="decideRow"><label>trigger at</label><span><input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:triggerThreshold" title="The trigger port decides when its value rises past this (0-1023, 512 by default)"></span></div>
                <div class="decideRow"><label></label><span><label class="decideCheck"><input type="checkbox" rv-checked="widget:binary" title="Off: a yes/no outlet sends how likely yes is, 0-1023. On: 1023 for yes, 0 for no."> yes/no outlets send 0 or 1023</label></span></div>
            </details>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/decide/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
