/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The agent-facing surface of Autora 3D. No React, no DOM: import this from Node or from a browser.
export { Engine, doJob } from './engine';
export type { Job, JobDone } from './engine';
export { execute } from './agent';
export type { AgentHost, ExecuteOptions, ToolResponse } from './agent';
export { TOOL_SPECS, toolByName } from './tools';
export type { ToolSpec } from './tools';
export { counterIds, emptyDoc, lostIn, parseDoc, settle, starterDoc } from './doc';
export type { Doc, IdGen } from './doc';
export type { CommandEntry, Who } from './commands';
export { AgentError } from './errors';
export { initManifold, manifoldReady } from '../utils/manifoldBoolean';
export { initPhysics } from '../physics/world';
export { planOf } from '../physics/plan';
export { World } from '../physics/world';
export { aboutOf } from '../physics/about';
export { apartOf } from '../physics/apart';
export type { ShapeSummary, SceneSummary } from './inspect';
// Designs written as text files, and what is done with them: compile, write back out, try, test, build.
export { compile, decompile, summary as designSummary, DesignError, FORMAT as DESIGN_FORMAT } from '../project/design';
export type { Files as DesignFiles } from '../project/design';
export { parseTab, isTryTab, runTab, sceneText, SceneError } from '../project/scene';
export { runTest, parseTest, testText } from '../project/stress';
export type { TestFile, TestReport } from '../project/stress';
export { runChecks, checksText } from '../project/checks';
export type { CheckResult } from '../project/checks';
export { evaluate, show, unitOf, FormulaError } from '../project/quantity';
export { validateStrength, physicsText } from '../project/validate';
export type { PhysicsCheck } from '../project/validate';
export { cutCSV, cutFiles, cutList, makingText } from '../project/making';
export { make3mf, layOut, bedText } from '../project/threemf';
export type { BedReport, PlateItem } from '../project/threemf';
/** The lines of a program, run the way the real board runs them: for the test that holds the two against each other. */
export { Program } from '../project/program';
// Tier 2: named versions, drawings brought in, comments on the model, a picture with no browser.
export { saveVersion, listVersions, restoreVersion, versionFiles, compareVersions, designFiles, versionsText, diffText, readIndex, VERSIONS_FILE } from '../project/versions';
export type { VersionEntry, VersionDiff } from '../project/versions';
export { parseDrawing, parseDXF, parseSVG, drawingPart, drawingText } from '../project/drawing';
export type { Drawing, Outline } from '../project/drawing';
export { addComment, resolveComment, editComment, removeComment, readComments, commentsText, COMMENTS_FILE } from '../project/comments';
export type { Comment } from '../project/comments';
export { makePNG, renderPixels } from '../project/png';
export type { PictureOptions } from '../project/png';
