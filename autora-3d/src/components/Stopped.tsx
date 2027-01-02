/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Component, ReactNode } from 'react';

/**
 * What stands where the modeller was when it could not go on, instead of an empty page: why, and the way back. The model is not
 * in this page's hands (Autora's server has it, or this browser's storage), so opening it again loses nothing.
 */
export class Stopped extends Component<{ children: ReactNode }, { why: string | null }> {
  state = { why: null as string | null };

  static getDerivedStateFromError(e: unknown) {
    const said = e instanceof Error ? e.message : String(e);
    return {
      why: /webgl/i.test(said)
        ? 'This browser is not giving the page any 3D graphics. Close other tabs or windows that use them, or turn on hardware acceleration in its settings.'
        : 'The 3D window ran into a problem and stopped.',
    };
  }

  render() {
    if (this.state.why === null) return this.props.children;
    return (
      <div role="alert" className="h-screen flex flex-col items-center justify-center gap-4 p-6 text-center text-sm text-slate-200">
        <p className="max-w-sm">{this.state.why} Your model is kept.</p>
        <button type="button" className="h-9 px-4 rounded-full bg-accent-500 text-white font-medium" onClick={() => window.location.reload()}>Open it again</button>
      </div>
    );
  }
}
