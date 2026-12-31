import { useEffect, useRef, type MutableRefObject } from "react";
import type { WorkspaceMode } from "../../lib/workspace";

interface FollowTo {
  /** The window the agent works in, while Follow is on and not waiting (lib/follow.ts). */
  target: WorkspaceMode | null | undefined;
  /** The canvas's piece that is worked on: what "panacea" means. */
  focus: string | null | undefined;
  ready: boolean;
  phone: boolean;
  /** Where the pieces are: asked again when one gets its place. */
  boxes: unknown;
  /** The piece that has the room, the one the person gave the room back from, and whether the camera is theirs. */
  filling: MutableRefObject<string | null>;
  left: MutableRefObject<string | null>;
  interacted: MutableRefObject<boolean>;
  jump: MutableRefObject<{ jump: (id: string | null, automatic?: boolean) => void } | null>;
}

/** Follow on the canvas (docs/PANACEA-SPEC.md, S-C4): the camera goes to the piece the agent works in. */
export function useFollowTo({ target, focus, ready, phone, boxes, filling, left, interacted, jump }: FollowTo): void {
  const before = useRef<WorkspaceMode | null>(null);
  /** Where Follow last put the room. */
  const followed = useRef<string | null>(null);
  useEffect(() => {
    const to = target === "panacea" ? focus : target ? `engine:${target}` : null;
    /* Follow goes on a few seconds after a press, with nothing new in the piece the person has just left: on a phone, where that piece would
       take all the room again (at once, or as soon as the room next changed: a menu opened), the canvas they asked for (Restore, The board) stays. */
    const stays = phone && !filling.current && !!left.current && (!to || left.current === to);
    if (target && !before.current && !stays) interacted.current = false;
    before.current = target ?? null;
    // Gone to once: a piece that has come since keeps the room until the agent works somewhere else.
    if (!to || !ready || stays || (filling.current && followed.current === to)) return;
    jump.current?.jump(to, true);
    if (filling.current === to) followed.current = to;
  }, [target, focus, ready, phone, boxes, filling, left, interacted, jump]);
}
