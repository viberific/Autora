"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CommandIcon, FolderLibraryIcon, PlusSignIcon, Edit02Icon, Delete02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "../ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { RenameProjectDialog } from "@/project/components/rename-project-dialog";
import { DeleteProjectDialog } from "@/project/components/delete-project-dialog";
import { ShortcutsDialog } from "@/actions/components/shortcuts-dialog";
import { ExportButton } from "./export-button";
import { useEditor } from "@/editor/use-editor";
import type { EditorCore } from "@/core";
import { openProject } from "next/navigation";
import { BLANK_NAME, isBlank } from "../../../autora/blank";

/**
 * OpenCut's editor header, less its website: no feedback form, no Discord, no
 * theme toggle (Autora's theme is the window's). What stays is the project's
 * own menu and name, and Export. "Exit project" becomes a way to move between
 * projects, because the window is one editor and has no projects page.
 */
export function EditorHeader() {
	/* The project's name is in the window's own bar above this (Autora Video · name), so it is not said twice:
	   it is renamed from the projects menu here. A slim row, the menu and Export. */
	return (
		<header className="bg-background flex h-[2.6rem] items-center justify-between px-3">
			<div className="flex items-center gap-1">
				<ProjectDropdown />
			</div>
			<nav className="flex items-center gap-2">
				<ExportButton />
			</nav>
		</header>
	);
}

type ProjectDialog = "delete" | "rename" | "shortcuts";
let askDialog: ((d: ProjectDialog) => void) | null = null;
/** Opens Rename, Delete project or Shortcuts: from this header's menu, or from the piece's menu (src/autora/piece.tsx), which has no header. */
export const openProjectDialog = (d: ProjectDialog) => askDialog?.(d);

type Core = EditorCore;

/** Leave this project for another one (or a new one, with null). */
export async function switchProject(editor: Core, id: string | null) {
	try {
		await editor.project.prepareExit();
	} finally {
		editor.project.closeProject();
		openProject(id);
	}
}

/** Delete a project. The open one is left before it is deleted, and for a blank one, not another chat's film: the editor's parts read
    the open project as they draw, and with it gone from under them the whole piece went blank and stayed so. */
export async function deleteProject(editor: Core, id: string) {
	if (editor.project.getActiveOrNull()?.metadata.id === id) await switchProject(editor, "new");
	await editor.project.deleteProjects({ ids: [id] });
	if (editor.project.getSavedProjects().some((p) => p.id === id)) throw new Error("The project is still there. Please try again.");
}

export async function newProject(editor: Core) {
	if (isBlank(editor)) return; // it is one already
	try {
		await editor.project.prepareExit();
		const id = await editor.project.createNewProject({ name: BLANK_NAME });
		editor.project.closeProject();
		openProject(id);
	} catch (error) {
		toast.error("Failed to create project", {
			description: error instanceof Error ? error.message : "Please try again",
		});
	}
}

/** The projects' dialogs, mounted once: the header has them, and a piece with no header mounts them itself. */
export function ProjectDialogs() {
	const [openDialog, setOpenDialog] = useState<ProjectDialog | null>(null);
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActive());
	useEffect(() => {
		askDialog = setOpenDialog;
		return () => { if (askDialog === setOpenDialog) askDialog = null; };
	}, []);

	const rename = async (name: string) => {
		try {
			if (name.trim() && name !== activeProject.metadata.name) {
				await editor.project.renameProject({ id: activeProject.metadata.id, name: name.trim() });
			}
		} catch (error) {
			toast.error("Failed to rename project", {
				description: error instanceof Error ? error.message : "Please try again",
			});
		} finally {
			setOpenDialog(null);
		}
	};

	const remove = async () => {
		try {
			await deleteProject(editor, activeProject.metadata.id);
		} catch (error) {
			toast.error("Not deleted", {
				description: error instanceof Error ? error.message : "Please try again",
			});
		} finally {
			setOpenDialog(null);
		}
	};

	return (
		<>
			<RenameProjectDialog
				isOpen={openDialog === "rename"}
				onOpenChange={(isOpen) => setOpenDialog(isOpen ? "rename" : null)}
				onConfirm={(name) => void rename(name)}
				projectName={activeProject.metadata.name || ""}
			/>
			<DeleteProjectDialog
				isOpen={openDialog === "delete"}
				onOpenChange={(isOpen) => setOpenDialog(isOpen ? "delete" : null)}
				onConfirm={() => void remove()}
				projectNames={[activeProject.metadata.name || ""]}
			/>
			<ShortcutsDialog isOpen={openDialog === "shortcuts"} onOpenChange={(isOpen) => setOpenDialog(isOpen ? "shortcuts" : null)} />
		</>
	);
}

function ProjectDropdown() {
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActive());
	const saved = useEditor((e) => e.project.getSavedProjects());

	useEffect(() => {
		void editor.project.loadAllProjects();
	}, [editor, activeProject.metadata.name]);

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button variant="ghost" size="icon" className="p-1 rounded-sm size-8" aria-label="Projects">
						<HugeiconsIcon icon={FolderLibraryIcon} className="size-5" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="z-100 w-56">
					<DropdownMenuItem onClick={() => void newProject(editor)} icon={<HugeiconsIcon icon={PlusSignIcon} />}>
						New project
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => openProjectDialog("rename")} icon={<HugeiconsIcon icon={Edit02Icon} />}>
						Rename
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => openProjectDialog("delete")} icon={<HugeiconsIcon icon={Delete02Icon} />}>
						Delete project
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => openProjectDialog("shortcuts")} icon={<HugeiconsIcon icon={CommandIcon} />}>
						Shortcuts
					</DropdownMenuItem>
					{saved.length > 1 && <DropdownMenuSeparator />}
					{saved
						.filter((p) => p.id !== activeProject.metadata.id)
						.slice(0, 8)
						.map((p) => (
							<DropdownMenuItem key={p.id} onClick={() => void switchProject(editor, p.id)}>
								<span className="truncate">{p.name}</span>
							</DropdownMenuItem>
						))}
				</DropdownMenuContent>
			</DropdownMenu>
			<ProjectDialogs />
		</>
	);
}
