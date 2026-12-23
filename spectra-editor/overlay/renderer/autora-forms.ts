/**
 * What the person has written in a form's boxes and the file does not hold yet, and the step that puts it in (the editor's own "Fill N
 * fields"). The page keeps it current (components/canvas/WorkspaceCanvasView.tsx); src/autora/keep.ts takes the step for the person once
 * they are out of the boxes (S-W5), so an answer is kept like a word typed anywhere else.
 */
export const formAnswers: { waiting: object | null; put: () => Promise<string[]> } = { waiting: null, put: async () => [] };
