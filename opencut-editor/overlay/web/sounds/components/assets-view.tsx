"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PauseIcon, PlayIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addSound } from "../../../autora/commands";

/* Autora's copy of this file. The original searched a server OpenCut runs for its own site, which is not here, so the panel said "No
   sounds available" to everything. The sounds come through Autora now (server/sounds.ts), and one put into the video is a file of
   the project, like a clip dropped on it, with its maker's name kept in its name when that has to be said. */

interface Sound { id: string; name: string; by: string; credit: string | null; seconds: number }

/** A press away for who has no word yet. */
const FIRST = ["Whoosh", "Click", "Pop", "Applause", "Rain", "Footsteps", "Door", "Birds"];
/** The library counts searches, so one is made when the typing rests, not at each letter. */
const REST_MS = 600;

const length = (seconds: number) => (seconds < 10 ? `${Math.max(0.1, seconds).toFixed(1)} s` : `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`);
const address = (id: string) => `/autora-sounds/${id}.mp3`;

export function SoundsView() {
	const [query, setQuery] = useState("");
	const [sounds, setSounds] = useState<Sound[] | null>(null);
	const [more, setMore] = useState(false);
	const [busy, setBusy] = useState(false);
	const [trouble, setTrouble] = useState<string | null>(null);
	const page = useRef(1);
	const asked = useRef(0);

	const search = useCallback(async (words: string, at: number) => {
		const mine = ++asked.current;
		page.current = at;
		setBusy(true);
		setTrouble(null);
		try {
			const res = await fetch(`/autora-sounds/search?${new URLSearchParams({ q: words, page: String(at) })}`);
			const said = (await res.json()) as { sounds?: Sound[]; more?: boolean; error?: string };
			if (mine !== asked.current) return;
			if (!res.ok || !said.sounds) throw new Error(said.error);
			const found = said.sounds;
			setSounds((had) => (at === 1 ? found : [...(had ?? []), ...found.filter((s) => !had?.some((h) => h.id === s.id))]));
			setMore(said.more === true);
		} catch (err) {
			if (mine === asked.current) setTrouble((err instanceof Error && err.message) || "The sounds could not be searched.");
		} finally {
			if (mine === asked.current) setBusy(false);
		}
	}, []);

	useEffect(() => {
		const words = query.trim();
		if (words.length < 2) {
			asked.current += 1;
			setSounds(null); setMore(false); setTrouble(null); setBusy(false);
			return;
		}
		const t = window.setTimeout(() => void search(words, 1), REST_MS);
		return () => window.clearTimeout(t);
	}, [query, search]);

	const player = useRef<HTMLAudioElement | null>(null);
	const [playing, setPlaying] = useState<string | null>(null);
	const stop = useCallback(() => { player.current?.pause(); player.current = null; setPlaying(null); }, []);
	useEffect(() => stop, [stop]);
	const play = (id: string) => {
		const again = playing === id;
		stop();
		if (again) return;
		const audio = new Audio(address(id));
		player.current = audio;
		setPlaying(id);
		const over = () => { if (player.current === audio) stop(); };
		audio.addEventListener("ended", over);
		audio.play().catch(() => { if (player.current === audio) toast.error("That sound does not play."); over(); });
	};

	const [adding, setAdding] = useState<string | null>(null);
	const add = async (sound: Sound) => {
		setAdding(sound.id);
		try {
			const res = await fetch(address(sound.id));
			if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error);
			await addSound(await res.blob(), sound.credit ?? sound.name);
			toast.success(sound.credit ? `Added at the playhead. Credit ${sound.by || "its maker"} where the video is shown.` : "Added at the playhead.");
		} catch (err) {
			toast.error((err instanceof Error && err.message) || "That sound was not added.");
		} finally {
			setAdding(null);
		}
	};

	return (
		<div className="flex h-full flex-col">
			<div className="p-2">
				<Input placeholder="Search sound effects" aria-label="Search sound effects" value={query} onChange={(e) => setQuery(e.currentTarget.value)} showClearIcon onClear={() => setQuery("")} />
			</div>
			<div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 pb-2">
				{!query.trim() && (
					<div className="flex flex-wrap gap-2 pt-1">
						{FIRST.map((word) => <Button key={word} variant="outline" size="sm" onClick={() => setQuery(word)}>{word}</Button>)}
					</div>
				)}
				{trouble && <p className="text-muted-foreground p-1 text-sm" role="status">{trouble}</p>}
				{!busy && !trouble && sounds?.length === 0 && <p className="text-muted-foreground p-1 text-sm" role="status">Nothing by that name.</p>}
				<ul aria-label="Sounds" aria-busy={busy}>
					{sounds?.map((sound) => (
						<li key={sound.id} className="hover:bg-accent flex items-center gap-1 rounded-md">
							<button type="button" className="flex min-w-0 flex-1 items-center gap-3 p-2 text-left" aria-label={`${playing === sound.id ? "Stop" : "Listen to"} ${sound.name}`} onClick={() => play(sound.id)}>
								<HugeiconsIcon icon={playing === sound.id ? PauseIcon : PlayIcon} className="size-5 shrink-0" />
								<span className="min-w-0">
									<span className="block truncate text-sm">{sound.name}</span>
									<span className="text-muted-foreground block truncate text-xs">{length(sound.seconds)}{sound.credit ? ` · credit ${sound.by || "its maker"}` : " · free to use"}</span>
								</span>
							</button>
							<Button variant="text" size="icon" className="mr-1 shrink-0" aria-label={`Add ${sound.name}`} title="Add at the playhead" disabled={adding !== null} onClick={() => void add(sound)}>
								<HugeiconsIcon icon={PlusSignIcon} />
							</Button>
						</li>
					))}
				</ul>
				{busy && <p className="text-muted-foreground p-1 text-sm" role="status">Searching…</p>}
				{more && !busy && <Button variant="outline" size="sm" className="mt-2" onClick={() => void search(query.trim(), page.current + 1)}>More</Button>}
			</div>
		</div>
	);
}
