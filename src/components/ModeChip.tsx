/** The chip that says the chat changed mode (Planning / Building), with the one-line reason it did. */
export function ModeChip({ to, model, reason }: { to: string; model?: string; reason?: string }) {
  const words = reason || (to === "plan" ? "Reading it first, before anything changes." : "Changes run from here.");
  return (
    <div className={`mode-chip is-${to}`}>
      <i aria-hidden="true" />
      <b>{to === "plan" ? "Planning" : "Building"}</b>
      {model && <span>· {model}</span>}
      <span>· {words}</span>
    </div>
  );
}
