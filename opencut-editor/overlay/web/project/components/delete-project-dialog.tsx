import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/* Autora's copy of this file. The original said to type DELETE and then deleted whether one had or not. */
export function DeleteProjectDialog({ isOpen, onOpenChange, onConfirm, projectNames }: {
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	onConfirm: () => void;
	projectNames: string[];
}) {
	return (
		<Dialog open={isOpen} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle className="truncate">{projectNames.length === 1 ? `Delete “${projectNames[0]}”?` : `Delete ${projectNames.length} projects?`}</DialogTitle>
				</DialogHeader>
				<DialogBody>
					<p className="text-sm">The edit and the files brought into it go for good. Videos exported from it stay.</p>
				</DialogBody>
				<DialogFooter>
					<Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
					<Button variant="destructive" onClick={onConfirm}>Delete</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
