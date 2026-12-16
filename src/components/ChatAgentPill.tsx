import { memo, type CSSProperties } from "react";
import { lookColors } from "../lib/agentlook";
import type { ChatAgent } from "../lib/derive";
import { AutoraMark } from "./AutoraMark";
import { IconX } from "./Icons";

/**
 * Who this chat is talking to, when it is not Autora: the agent the person named with @, in its own mark and colour, sat on
 * the message box for as long as it holds the chat. Its × hands the chat back to Autora; @ another agent swaps it. Drawn only
 * while an agent holds the chat, so a chat with Autora carries nothing extra.
 */
export const ChatAgentPill = memo(function ChatAgentPill({ agent, onRemove, busy }: {
  agent: ChatAgent;
  /** Back to Autora. */
  onRemove: () => void;
  /** A turn is running: the change applies from the next message, and the pill says so on hover. */
  busy: boolean;
}) {
  const tint = agent.look ? lookColors(agent.look).css["--accent-rgb"] : null;
  return (
    <div
      className="chat-agent-pill"
      style={tint ? ({ "--pill-rgb": tint } as CSSProperties) : undefined}
      title={`${agent.name}${agent.role ? `, ${agent.role},` : ""} answers in this chat until you take them off. @ another agent to switch.`}
    >
      <AutoraMark size={14} look={agent.look} state="rest" />
      <span className="chat-agent-name">{agent.name}</span>
      {agent.role && <span className="chat-agent-role">{agent.role}</span>}
      <button
        type="button"
        className="chat-agent-off"
        onClick={onRemove}
        aria-label={`Stop talking to ${agent.name}: Autora answers again${busy ? " from your next message" : ""}`}
        title={`Back to Autora${busy ? " from your next message" : ""}`}
      >
        <IconX size={11} />
      </button>
    </div>
  );
});
