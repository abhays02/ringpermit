(() => {
  "use strict";
  const scenarios = {
    deploy: {
      agent: "GitHub agent", symbol: "#i-code", title: "Promote staging build",
      description: "Build 42 passed its checks. The agent needs permission before deploying the preview.",
      summary: "Build 42 passed its checks. Deploy the preview?",
      approved: "Preview deployment is allowed.", declined: "Deployment remains blocked."
    },
    email: {
      agent: "Email agent", symbol: "#i-mail", title: "Send the drafted email?",
      description: "The agent drafted a fictional status update for your project team. It needs your decision before sending.",
      summary: "A fictional team status update is ready. Send it?",
      approved: "Sending the draft is allowed.", declined: "The draft stays unsent."
    },
    research: {
      agent: "Research agent", symbol: "#i-search", title: "Focus on competitor pricing?",
      description: "The agent found two useful research directions. Decide whether pricing should be the priority, or give it a clarification.",
      summary: "Prioritize competitor pricing in the analysis?",
      approved: "Pricing can become the next focus.", declined: "The agent pauses that research direction."
    }
  };
  const $ = (id) => document.getElementById(id);
  const buttons = [...document.querySelectorAll("[data-scenario]")];
  const screens = ["phone-idle", "phone-ring", "phone-reply", "phone-outcome"];
  let selected = "deploy", state = "idle", timer = null;
  let activity = [];
  const renderScreen = (active) => {
    screens.forEach(id => { $(id).hidden = id !== active; });
    $("demo-phone").classList.toggle("ringing", active === "phone-ring");
  };
  const announce = text => { $("announcement").textContent = text; };
  const setStatus = (title, copy, style = "") => {
    $("status-title").textContent = title;
    $("status-copy").textContent = copy;
    $("status-box").className = "status-box" + (style ? " " + style : "");
    announce(title + ". " + copy);
  };
  const renderTimeline = () => {
    $("timeline").replaceChildren();
    activity.forEach(({title, detail, type}) => {
      const item = document.createElement("li");
      item.className = type || "";
      const dot = document.createElement("span");
      dot.setAttribute("aria-hidden", "true");
      const text = document.createElement("div");
      const heading = document.createElement("strong");
      const description = document.createElement("small");
      heading.textContent = title;
      description.textContent = detail;
      text.append(heading, description);
      item.append(dot, text);
      $("timeline").append(item);
    });
  };
  const record = (title, detail, type = "complete") => {
    activity.push({title, detail, type});
    renderTimeline();
  };
  const setScenario = (scenario) => {
    if (!Object.hasOwn(scenarios, scenario) || state !== "idle") return;
    selected = scenario;
    const current = scenarios[scenario];
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.scenario === scenario)));
    $("scenario-title").textContent = current.title;
    $("scenario-description").textContent = current.description;
    $("incoming-title").textContent = current.title;
    $("incoming-agent").textContent = current.agent;
    $("incoming-summary").textContent = current.summary;
    $("log-agent").textContent = current.agent;
    $("idle-agent").textContent = current.agent;
    $("idle-title").textContent = current.title;
    $("idle-summary").textContent = current.summary;
    $("idle-icon").setAttribute("href", current.symbol);
    $("log-icon").setAttribute("href", current.symbol);
  };
  const reset = (focus = false) => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    state = "idle";
    buttons.forEach(button => { button.disabled = false; });
    $("start").disabled = false;
    $("start-label").textContent = "Start demo call";
    $("agent-connection").textContent = "Ready";
    $("reply-text").value = "";
    activity = [{title:"Ready to send", detail:"No request has been sent.", type:"complete"}];
    renderTimeline();
    renderScreen("phone-idle");
    setStatus("Waiting for you to start", "Start a demo call on the phone to see what happens.");
    setScenario(selected);
    if (focus) $("start").focus();
  };
  const start = () => {
    if (state !== "idle") return;
    state = "sending";
    buttons.forEach(button => { button.disabled = true; });
    $("start").disabled = true;
    $("start-label").textContent = "Calling…";
    $("agent-connection").textContent = "Sending request";
    activity = [];
    record("Request created", scenarios[selected].title);
    setStatus("Sending simulated request", "Preparing the local phone preview.", "waiting");
    timer = window.setTimeout(() => {
      timer = null;
      if (state !== "sending") return;
      state = "ringing";
      renderScreen("phone-ring");
      record("Phone preview ringing", "Waiting for a human decision.", "current");
      $("agent-connection").textContent = "Awaiting input";
      setStatus("Your decision is needed", "Choose one of the actions on the simulated phone.", "waiting");
      $("approve").focus({preventScroll:true});
    }, 550);
  };
  const complete = (decision, note = "") => {
    if ((decision === "responded" && state !== "replying") || (decision !== "responded" && state !== "ringing")) return;
    state = "complete";
    const current = scenarios[selected];
    activity = activity.map(item => ({...item, type:"complete"}));
    renderTimeline();
    const approved = decision === "approved";
    const declined = decision === "declined";
    const title = approved ? "Approved" : declined ? "Declined" : "Reply sent";
    const consequence = approved ? current.approved : declined ? current.declined : "The agent uses your clarification before taking another action.";
    $("result-icon").setAttribute("href", approved ? "#i-check" : declined ? "#i-x" : "#i-reply");
    $("outcome-icon").className = "outcome-icon " + (approved ? "" : declined ? "declined" : "responded");
    $("outcome-title").textContent = title;
    $("outcome-copy").textContent = consequence;
    $("agent-connection").textContent = approved ? "Permitted" : declined ? "Blocked" : "Input received";
    record("Human answered", declined ? "Request declined." : approved ? "Approval granted." : note);
    record(approved ? "Agent resumes" : declined ? "Agent stops this action" : "Agent considers the reply", consequence);
    renderScreen("phone-outcome");
    $("start-label").textContent = "Simulation complete";
    setStatus(title + " · simulation complete", consequence, declined ? "failure" : "success");
    $("again").focus({preventScroll:true});
  };
  buttons.forEach(button => button.addEventListener("click", () => setScenario(button.dataset.scenario)));
  $("start").addEventListener("click", start);
  $("reset").addEventListener("click", () => reset(true));
  $("again").addEventListener("click", () => reset(true));
  $("approve").addEventListener("click", () => complete("approved"));
  $("decline").addEventListener("click", () => complete("declined"));
  $("show-reply").addEventListener("click", () => {
    if (state !== "ringing") return;
    state = "replying";
    renderScreen("phone-reply");
    $("reply-text").focus({preventScroll:true});
  });
  $("back-reply").addEventListener("click", () => {
    if (state !== "replying") return;
    state = "ringing";
    renderScreen("phone-ring");
    $("show-reply").focus({preventScroll:true});
  });
  $("send-reply").addEventListener("click", () => {
    const input = $("reply-text");
    const reply = input.value.trim();
    if (!reply) {
      input.setCustomValidity("Please enter a reply.");
      input.reportValidity();
      input.focus();
      return;
    }
    input.setCustomValidity("");
    complete("responded", reply);
  });
  $("reply-text").addEventListener("input", () => $("reply-text").setCustomValidity(""));
  $("copy-example").addEventListener("click", async () => {
    const button = $("copy-example");
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText($("code-example").textContent.trim());
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select text";
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents($("code-example"));
      selection.removeAllRanges();
      selection.addRange(range);
    }
    window.setTimeout(() => {button.textContent = "Copy";}, 1800);
  });
  reset();
})();
