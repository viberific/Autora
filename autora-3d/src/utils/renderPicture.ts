/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { renderSteps, type PictureOptions } from '../project/picture';

/** How long it works before the window gets its turn, ms: short enough that nothing the person does waits. */
const TURN_MS = 24;

/**
 * A finished picture of the model to keep (File, Render a picture), drawn by the processor alone in short turns, so that a
 * computer with no graphics chip makes the same one, and goes on working meanwhile. `progress` is told how far it is, 0 to 1.
 */
export async function renderPicture(doc: Doc, options: PictureOptions, progress: (done: number) => void): Promise<Blob> {
  const steps = renderSteps(doc, { fine: true, ...options });
  const turn = new MessageChannel();
  const rest = () => new Promise<void>((go) => { turn.port1.onmessage = () => go(); turn.port2.postMessage(0); });
  for (;;) {
    const until = performance.now() + TURN_MS;
    let step = steps.next();
    while (!step.done && performance.now() < until) step = steps.next();
    if (step.done !== true) { progress(step.value); await rest(); continue; }
    turn.port1.close();
    const { width, height, pixels } = step.value;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [width, height];
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    return new Promise((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error('The picture could not be written.'))), 'image/png'));
  }
}
