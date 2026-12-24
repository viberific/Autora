import type { TurnRoute } from "../lib/derive";

/** A model id as a person reads it: the vendor's prefix and a date stamp dropped ("claude-sonnet-5-5-20261001" to "claude-sonnet-5-5"). */
export function modelShort(model: string): string {
  const tail = model.split("/").pop() ?? model;
  return tail.replace(/[-@]\d{8}$/, "").replace(/[-:]latest$/, "") || model;
}

/**
 * The right half of the desktop header: which model this chat is on (the one the router picked for the newest message,
 * or the chat's own from /model), pressed to switch, and an amber dot while something in Autora went wrong that nobody has looked
 * at, pressed to see it. Each is there only while it has something to say.
 */
export function ChatStatus({ route, pinned, onSwitch, fresh, onOpenLog }: {
  route: TurnRoute | null;
  /** The chat's own model, from /model. */
  pinned: { provider: string; model: string } | null;
  /** Opens the model list (the composer's /model). */
  onSwitch: () => void;
  /** The harness log has an entry not looked at yet. */
  fresh: boolean;
  onOpenLog: () => void;
}) {
  const model = pinned?.model || route?.model || "";
  const why = pinned
    ? `This chat is held to ${model}. Press to switch.`
    : route
      ? `Automatic picked ${model} for the ${route.live ? "message it is working on" : "last message"}. Press to switch.`
      : "";
  return (
    <span className="chat-status">
      {model && (
        <button type="button" className="badge chat-model" data-gives-way="3" onClick={onSwitch} title={why} aria-label={`Model: ${model}. Switch model`}>
          <span className="chat-model-name">{modelShort(model)}</span>
        </button>
      )}
      {fresh && (
        <button type="button" className="chat-health" onClick={onOpenLog} title="Something in Autora went wrong. Press to see what." aria-label="Something in Autora went wrong: see what">
          <span aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
