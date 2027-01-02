/** Bring one turn of the open chat into view and mark it for a moment, once the chat has drawn it: where a search result was
    said (components/FindBox.tsx). Gives up after a few seconds, leaving the chat where it opened. */
export function showTurn(turn: number) {
  const until = Date.now() + 6_000;
  let held = 0;
  const look = () => {
    const card = document.querySelector<HTMLElement>(`.turn[data-turn="${turn}"]`);
    if (!card) { if (Date.now() < until) window.setTimeout(look, 80); return; }
    card.scrollIntoView({ block: "start" });
    card.classList.add("is-found");
    // A chat that has just opened scrolls itself to its end as it is laid out: put back until it has settled.
    if (held++ < 5) window.setTimeout(look, 120);
    else window.setTimeout(() => card.classList.remove("is-found"), 1_600);
  };
  look();
}
