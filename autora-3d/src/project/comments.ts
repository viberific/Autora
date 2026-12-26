/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Notes left on the model: a comment is a point in the model's own numbers (mm: x right, y away, z up), the text of what
 * should change there, and whether it is done. They live in the project as comments.json beside the design, so a person and
 * the agent both see the same list, and a comment can be answered by a later version.
 */
import { DesignError, type Files } from './design';

export interface Comment {
  id: string;
  /** What should change here. */
  text: string;
  /** Where on the model, mm. */
  at: [number, number, number];
  /** The part or shape it was left on, when it was left on one. */
  part?: string;
  bodyId?: string;
  createdAt: string;
  author?: string;
  resolved?: boolean;
  /** What was done about it, when it is resolved. */
  answer?: string;
}

export interface CommentFile {
  format: string;
  comments: Comment[];
}

export const COMMENTS_FILE = 'comments.json';
const FORMAT = 'autora-3d/1';

export function readComments(files: Files): Comment[] {
  const raw = files[COMMENTS_FILE];
  if (!raw) return [];
  try {
    const j = JSON.parse(raw) as CommentFile;
    return Array.isArray(j.comments) ? j.comments : [];
  } catch {
    throw new DesignError(`${COMMENTS_FILE} is not valid JSON.`);
  }
}

const writeComments = (files: Files, comments: Comment[]): Files => ({
  ...files,
  [COMMENTS_FILE]: JSON.stringify({ format: FORMAT, comments }, null, 1),
});

/** Leaves a note on the model. Returns the files with it in, and the comment made. */
export function addComment(files: Files, text: string, at: [number, number, number], opts: { part?: string; bodyId?: string; author?: string } = {}): { files: Files; comment: Comment } {
  const clean = text.trim();
  if (!clean) throw new DesignError('A comment needs something to say.');
  if (!Array.isArray(at) || at.length !== 3 || !at.every((n) => Number.isFinite(n))) throw new DesignError('A comment needs a point on the model: [x, y, z] in mm.');
  const comments = readComments(files);
  const n = comments.reduce((m, c) => Math.max(m, Number(c.id.replace(/^c/, '')) || 0), 0) + 1;
  const comment: Comment = {
    id: `c${n}`,
    text: clean,
    at: [Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100, Math.round(at[2] * 100) / 100],
    ...(opts.part ? { part: opts.part } : {}),
    ...(opts.bodyId ? { bodyId: opts.bodyId } : {}),
    createdAt: new Date().toISOString(),
    ...(opts.author ? { author: opts.author } : {}),
  };
  return { files: writeComments(files, [...comments, comment]), comment };
}

/** Marks a comment done, with a line on what was done about it. */
export function resolveComment(files: Files, id: string, answer?: string): Files {
  const comments = readComments(files);
  const hit = comments.find((c) => c.id === id);
  if (!hit) throw new DesignError(`No comment ${id}.`, comments.length ? `Comments: ${comments.map((c) => c.id).join(', ')}` : 'None have been left.');
  return writeComments(files, comments.map((c) => (c.id === id ? { ...c, resolved: true, ...(answer ? { answer } : {}) } : c)));
}

/** Changes a comment's words. */
export function editComment(files: Files, id: string, text: string): Files {
  const comments = readComments(files);
  if (!comments.some((c) => c.id === id)) throw new DesignError(`No comment ${id}.`);
  return writeComments(files, comments.map((c) => (c.id === id ? { ...c, text: text.trim() } : c)));
}

export function removeComment(files: Files, id: string): Files {
  const comments = readComments(files);
  if (!comments.some((c) => c.id === id)) throw new DesignError(`No comment ${id}.`);
  return writeComments(files, comments.filter((c) => c.id !== id));
}

export function commentsText(comments: Comment[]): string[] {
  if (!comments.length) return ['  No comments on the model.'];
  return comments.map((c) => `  ${c.resolved ? '✓' : '•'} ${c.id} at [${c.at.join(', ')}]${c.part ? ` on ${c.part}` : ''}: ${c.text}${c.answer ? ` — ${c.answer}` : ''}`);
}
