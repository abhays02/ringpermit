"use strict";
const feedback = document.getElementById("copy-feedback");
for (const button of document.querySelectorAll(".copy")) {
  button.hidden = false;
  button.addEventListener("click", async () => {
    const value = button.closest(".snippet").querySelector("code").textContent;
    try {
      if (!navigator.clipboard || !window.isSecureContext) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(button.closest(".snippet").querySelector("code"));
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.textContent = "Text selected. Use your device's Copy command.";
      button.textContent = "Selected";
      setTimeout(() => { button.textContent = "Copy"; }, 2200);
      return;
    }
    feedback.textContent = "Code copied.";
    button.textContent = "Copied";
    setTimeout(() => { button.textContent = "Copy"; }, 2200);
  });
}
const menu = document.getElementById("section-select");
if (menu) {
  menu.closest(".mobile-menu").hidden = false;
  menu.addEventListener("change", () => { location.hash = menu.value; });
}
const links = Array.from(document.querySelectorAll(".desktop-nav a[href^='#']"));
const sections = links.map(link => document.querySelector(link.hash)).filter(Boolean);
function syncNavigation() {
  let active = sections[0];
  for (const section of sections) {
    if (section.getBoundingClientRect().top <= 155) active = section;
    else break;
  }
  if (!active) return;
  for (const link of links) {
    if (link.hash === "#" + active.id) {
      link.classList.add("active");
      link.setAttribute("aria-current", "location");
    } else {
      link.classList.remove("active");
      link.removeAttribute("aria-current");
    }
  }
  if (menu && document.activeElement !== menu) menu.value = "#" + active.id;
}
let queued = false;
function queueNavigation() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { syncNavigation(); queued = false; });
}
window.addEventListener("scroll", queueNavigation, { passive: true });
window.addEventListener("hashchange", queueNavigation);
window.addEventListener("resize", queueNavigation, { passive: true });
syncNavigation();
