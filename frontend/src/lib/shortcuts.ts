import { useEffect, useRef } from "react";

/** Two-key page shortcuts: press G, then the letter. One table drives the handler, the palette hints and the help sheet. */
export const GO_KEYS: Record<string, string> = {
  o: "/", c: "/campaigns", b: "/budget", e: "/experiments", r: "/compliance", a: "/audit", s: "/system",
};

export const SHORTCUTS: { group: string; items: { keys: string[]; label: string }[] }[] = [
  { group: "Anywhere", items: [
    { keys: ["Ctrl", "K"], label: "Open the command palette" },
    { keys: ["/"], label: "Open the command palette" },
    { keys: ["?"], label: "Show this list" },
    { keys: ["["], label: "Collapse or expand the sidebar" },
  ] },
  { group: "Go to a page", items: [
    { keys: ["G", "O"], label: "Overview" },
    { keys: ["G", "C"], label: "Campaigns" },
    { keys: ["G", "B"], label: "Budget Optimizer" },
    { keys: ["G", "E"], label: "Experiments" },
    { keys: ["G", "R"], label: "Compliance (review)" },
    { keys: ["G", "A"], label: "Decision Audit" },
    { keys: ["G", "S"], label: "System Analytics" },
  ] },
  { group: "In the command palette", items: [
    { keys: ["↑", "↓"], label: "Move through results" },
    { keys: ["Enter"], label: "Open the result" },
    { keys: ["Shift", "Enter"], label: "Open a decision request in the Budget Optimizer" },
    { keys: ["Esc"], label: "Close" },
  ] },
];

/** True while the user is typing somewhere, so single-key shortcuts must stay quiet. */
export function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.getAttribute("role") === "combobox";
}

type Handlers = { palette: () => void; help: () => void; sidebar: () => void; go: (path: string) => void };

/** Global keyboard shortcuts. A "G" waits up to 1.2 s for the page letter. */
export function useShortcuts(h: Handlers) {
  const ref = useRef(h);
  ref.current = h;
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "k") { e.preventDefault(); ref.current.palette(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector("[role=dialog]")) return;
      if (pendingG && Date.now() - pendingG < 1200) {
        pendingG = 0;
        const path = GO_KEYS[k.toLowerCase()];
        if (path) { e.preventDefault(); ref.current.go(path); }
        return;
      }
      if (k === "g" || k === "G") { pendingG = Date.now(); return; }
      if (k === "/") { e.preventDefault(); ref.current.palette(); }
      else if (k === "?") { e.preventDefault(); ref.current.help(); }
      else if (k === "[") { e.preventDefault(); ref.current.sidebar(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
