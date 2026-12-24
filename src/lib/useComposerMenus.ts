import { useEffect, useMemo, useState } from "react";
import type { SlashItem } from "../components/SlashMenu";
import type { Attachment } from "./attachments";
import { choicesFor, suggest as suggestCommands, type Choice } from "./commands";
import { fileMatches, fileRefAt, type Referable } from "./filerefs";
import { mentionAt, mentionMatches, type Mentionable } from "./mentions";
import { fetchArtifacts } from "./notebooks";
import { readJson } from "./poll";

/**
 * What the composer's menus offer for the draft as it stands, with the caret where it is: the agents an "@" can address,
 * the saved files a "/word" can name, the commands a draft starting with "/" could be, and a command's own choices
 * (/model's list of models). Each list is fetched the first time it is needed. Moved out of App (docs/REVIEW-2026-12.md
 * R16); what the person picks, and where the highlight is, stay with the composer in App.
 *
 * `liveTurn`: the chat is connected and a turn is running (some commands are only offered then).
 */
export function useComposerMenus(draft: string, caret: number, attached: readonly Attachment[], liveTurn: boolean) {
  // ------------------------------------------------------------ @-mentions --
  /** The agents that can be addressed, fetched the first time an "@" is typed. */
  const [mentionable, setMentionable] = useState<Mentionable[] | null>(null);
  const typing = useMemo(() => mentionAt(draft, caret), [draft, caret]);
  useEffect(() => {
    if (!typing || mentionable) return;
    let alive = true;
    void readJson<any>("/api/agents").then((j: { agents?: (Mentionable & { enabled: boolean; builtin?: boolean })[] }) => {
      if (alive) setMentionable((j.agents ?? []).filter((a) => a.enabled && !a.builtin).map(({ id, name, role }) => ({ id, name, role })));
    }).catch(() => { if (alive) setMentionable([]); });
    return () => { alive = false; };
  }, [typing, mentionable]);
  const mentionOffered = useMemo(
    () => (typing && mentionable ? mentionMatches(mentionable, typing.query) : []),
    [typing, mentionable],
  );

  // ---------------------------------------------------- "/" file references --
  /** The saved files a "/word" can name (lib/filerefs.ts), read again each time a new "/" is typed so a file saved a
      moment ago is there. */
  const [referable, setReferable] = useState<Referable[] | null>(null);
  const fileTyping = useMemo(() => fileRefAt(draft, caret), [draft, caret]);
  const fileTypingFrom = fileTyping ? fileTyping.from : -1;
  useEffect(() => {
    if (fileTypingFrom < 0) return;
    let alive = true;
    void fetchArtifacts().then((list) => {
      if (alive) setReferable(list.map(({ id, name, mime, size, ts }) => ({ id, name, mime, size, ts })));
    }).catch(() => { if (alive) setReferable((now) => now ?? []); });
    return () => { alive = false; };
  }, [fileTypingFrom]);
  const filesOffered = useMemo(
    () => (fileTyping && referable ? fileMatches(referable, fileTyping.query, new Set(attached.map((f) => f.id))) : []),
    [fileTyping, referable, attached],
  );
  const slashOffered = useMemo(
    () => suggestCommands(draft, liveTurn),
    [draft, liveTurn],
  );
  /* /model's list: every model a connected provider has, fetched when "/model" is typed (it changes as keys do). */
  const [modelChoices, setModelChoices] = useState<Choice[]>([]);
  const wantsModels = /^\/model\b/i.test(draft);
  useEffect(() => {
    if (!wantsModels) return;
    let live = true;
    void readJson<any>("/api/models/available").then((body: { models?: Array<{ provider: string; provider_label: string; model: string; label: string; subscription: boolean; named: boolean }> }) => {
      if (!live) return;
      setModelChoices([
        { value: "default", label: "Default", hint: "What Settings chooses (Automatic picks per chat)" },
        ...(body.models ?? []).map((m) => ({
          value: `${m.provider}/${m.model}`,
          label: `${m.label} · ${m.provider_label}`,
          hint: m.subscription ? "Subscription" : m.named ? "Settings' model" : "",
        })),
      ]);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [wantsModels]);
  const argChoices = useMemo(() => choicesFor(draft, { models: modelChoices }), [draft, modelChoices]);
  const slashItems = useMemo<SlashItem[]>(() => argChoices
    ? argChoices.choices.slice(0, 40).map((choice) => ({ kind: "choice" as const, command: argChoices.command, choice }))
    : [
      ...slashOffered.map((command) => ({ kind: "command" as const, command })),
      ...filesOffered.map((file) => ({ kind: "file" as const, file })),
    ], [argChoices, slashOffered, filesOffered]);

  return { typing, mentionOffered, fileTyping, modelChoices, slashItems };
}
