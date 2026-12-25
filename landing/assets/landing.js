(() => {
  "use strict";
  const examples = {
    deploy: {
      agent: "GitHub agent", icon:"#i-code", title:"Promote staging build?",
      description:"Build 42 passed its checks. The agent is waiting for permission to deploy.",
      summary:"Build 42 passed its checks. Deploy the preview?",
      approved:"In this example, the agent may deploy the preview.", declined:"The deployment remains blocked."
    },
    email: {
      agent:"Email agent", icon:"#i-mail", title:"Send the drafted update?",
      description:"A fictional project update needs review before it is sent.",
      summary:"The drafted team update is ready. Should it be sent?",
      approved:"The simulated agent is permitted to send the draft.", declined:"The draft stays unsent."
    },
    research: {
      agent:"Research agent", icon:"#i-search", title:"Focus on competitor pricing?",
      description:"The agent found a few useful research paths and needs a priority.",
      summary:"Prioritize competitor pricing for the analysis?",
      approved:"Pricing can become its next research focus.", declined:"That research direction is paused."
    }
  };
  const $=id=>document.getElementById(id);
  const options=[...document.querySelectorAll("[data-scenario]")];
  const panels=["panel-idle","panel-ring","panel-reply","panel-outcome"];
  const lab=$("lab");
  const reduceMotion=window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let selected="deploy",state="idle",timer=null,events=[];
  const animatePanel=panel=>{
    panels.forEach(id=>{$(id).hidden=id!==panel;$(id).classList.remove("entering");});
    if(!reduceMotion)$(panel).classList.add("entering");
  };
  const setState=(next, label)=>{
    state=next;
    lab.dataset.state=next;
    $("lab-status").textContent=label;
    $("call-state").textContent=label;
  };
  const setStatus=(title,copy,tone="")=>{
    $("status-title").textContent=title;
    $("status-copy").textContent=copy;
    $("result-status").className="result-status"+(tone?" "+tone:"");
    $("announcement").textContent=title+". "+copy;
  };
  const addEvent=(title,detail,tone="complete")=>{
    const item=document.createElement("li"),dot=document.createElement("span"),copy=document.createElement("div"),heading=document.createElement("strong"),desc=document.createElement("small");
    item.className=tone+(reduceMotion?"":" new-event");
    dot.setAttribute("aria-hidden","true");
    heading.textContent=title;desc.textContent=detail;
    copy.append(heading,desc);item.append(dot,copy);
    $("timeline").append(item);events.push(item);
  };
  const clearEvents=()=>{events=[];$("timeline").replaceChildren();};
  const useExample=key=>{
    if(!Object.hasOwn(examples,key)||state!=="idle")return;
    selected=key;
    const example=examples[key];
    options.forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.scenario===key)));
    $("scenario-title").textContent=example.title;
    $("scenario-description").textContent=example.description;
    $("caller-name").textContent=example.agent;
    $("caller-icon").setAttribute("href",example.icon);
    $("idle-title").textContent=example.title;
    $("idle-summary").textContent=example.summary;
    $("incoming-title").textContent=example.title;
    $("incoming-summary").textContent=example.summary;
  };
  const reset=(focus=false)=>{
    if(timer!==null)window.clearTimeout(timer);
    timer=null;
    setState("idle","Ready for a request");
    options.forEach(button=>{button.disabled=false;});
    $("start").disabled=false;
    $("start-label").textContent="Send test request";
    $("reply-text").value="";
    $("reply-text").setCustomValidity("");
    clearEvents();addEvent("Ready to ask","No request has been sent.");
    animatePanel("panel-idle");
    setStatus("Standing by","Send a test request to see the handoff.");
    useExample(selected);
    if(focus)$("start").focus({preventScroll:true});
  };
  const start=()=>{
    if(state!=="idle")return;
    setState("sending","Sending simulated request");
    options.forEach(button=>{button.disabled=true;});
    $("start").disabled=true;$("start-label").textContent="Sending...";
    clearEvents();addEvent("Created request",examples[selected].title);
    setStatus("Agent is sending","Preparing the local preview.","waiting");
    timer=window.setTimeout(()=>{
      timer=null;
      if(state!=="sending")return;
      setState("ringing","Incoming simulated request");
      animatePanel("panel-ring");
      addEvent("The request reaches you","Waiting for a human decision.","current");
      setStatus("Your decision is needed","Approve, decline, or send a reply.","waiting");
      $("approve").focus({preventScroll:true});
    },reduceMotion?0:620);
  };
  const finish=(result,reply="")=>{
    if(result==="responded"?state!=="replying":state!=="ringing")return;
    const approved=result==="approved",declined=result==="declined",label=approved?"Approved":declined?"Declined":"Reply sent";
    const example=examples[selected],consequence=approved?example.approved:declined?example.declined:"The simulated agent has received your clarification before proceeding.";
    events.forEach(item=>item.className="complete");
    setState("complete",label+" in simulation");
    $("result-icon").setAttribute("href",approved?"#i-check":declined?"#i-x":"#i-reply");
    $("outcome-icon").className="finish-icon"+(approved?"":declined?" declined":" responded");
    $("outcome-title").textContent=label;
    $("outcome-copy").textContent=consequence;
    addEvent("Human answered",approved?"Approval granted.":declined?"Request declined.":reply);
    addEvent(approved?"Agent may continue":declined?"Agent stops this action":"Agent receives context",consequence);
    animatePanel("panel-outcome");
    setStatus(label+" · simulation complete",consequence,declined?"failure":"success");
    $("again").focus({preventScroll:true});
  };
  options.forEach(button=>button.addEventListener("click",()=>useExample(button.dataset.scenario)));
  $("start").addEventListener("click",start);
  $("try-demo").addEventListener("click",start);
  $("reset").addEventListener("click",()=>reset(true));
  $("again").addEventListener("click",()=>reset(true));
  $("approve").addEventListener("click",()=>finish("approved"));
  $("decline").addEventListener("click",()=>finish("declined"));
  $("show-reply").addEventListener("click",()=>{
    if(state!=="ringing")return;
    setState("replying","Writing a reply");
    animatePanel("panel-reply");$("reply-text").focus({preventScroll:true});
  });
  $("back-reply").addEventListener("click",()=>{
    if(state!=="replying")return;
    setState("ringing","Incoming simulated request");
    animatePanel("panel-ring");$("show-reply").focus({preventScroll:true});
  });
  $("send-reply").addEventListener("click",()=>{
    const value=$("reply-text").value.trim();
    if(!value){$("reply-text").setCustomValidity("Please enter a reply.");$("reply-text").reportValidity();$("reply-text").focus();return;}
    $("reply-text").setCustomValidity("");finish("responded",value);
  });
  $("reply-text").addEventListener("input",()=>$("reply-text").setCustomValidity(""));
  document.documentElement.classList.add("has-js");
  let pausedMotion = !!reduceMotion;
  const setMotion = (paused)=>{
    pausedMotion=paused;
    document.documentElement.dataset.motion=paused?"paused":"active";
    $("motion-toggle").setAttribute("aria-pressed",String(paused));
    $("motion-icon").setAttribute("href",paused?"#i-play":"#i-pause");
    $("motion-label").textContent=paused?"Resume motion":"Pause motion";
  };
  $("motion-toggle").addEventListener("click",()=>setMotion(!pausedMotion));
  setMotion(pausedMotion);
  if(!reduceMotion && "IntersectionObserver" in window){
    const observer=new window.IntersectionObserver(entries=>{
      entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add("in-view");observer.unobserve(entry.target);}});
    },{threshold:.25});
    [$("flow-visual"),$("protocol-stack")].forEach(element=>observer.observe(element));
  }else{
    [$("flow-visual"),$("protocol-stack")].forEach(element=>element.classList.add("in-view"));
  }
  if(!reduceMotion && window.matchMedia?.("(hover:hover) and (pointer:fine)").matches){
    const art=$("hero-art");
    let frame=null;
    art.addEventListener("pointermove",event=>{
      if(pausedMotion)return;
      if(frame!==null)window.cancelAnimationFrame(frame);
      frame=window.requestAnimationFrame(()=>{
        frame=null;
        const bounds=art.getBoundingClientRect();
        const x=(event.clientX-bounds.left-bounds.width/2)*.022;
        const y=(event.clientY-bounds.top-bounds.height/2)*.022;
        art.style.setProperty("--jx",x+"px");art.style.setProperty("--jy",y+"px");
      });
    });
    art.addEventListener("pointerleave",()=>{
      if(frame!==null)window.cancelAnimationFrame(frame);
      frame=null;art.style.setProperty("--jx","0px");art.style.setProperty("--jy","0px");
    });
  }
  reset();
})();
