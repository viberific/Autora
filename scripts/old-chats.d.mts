/* eslint-disable @typescript-eslint/no-explicit-any -- payloads, as in the tests */
/** What tests/update.test.ts uses of old-chats.mjs, which is plain JavaScript so that a build machine can run it as it is. */
type Found = Record<string, Record<string, any>>;
interface Model { port: number; asked: { system: string; messages: any[]; tools: string[] }[]; stop(): Promise<void> }
export function startModel(host?: string): Promise<Model>;
export function talk(base: string): { must(method: string, url: string, body?: unknown): Promise<any> };
export function look(base: string): Promise<Found>;
export function missing(was: unknown, now: unknown, at?: string): string[];
export function carryOn(base: string, model: Model, modelUrl: string, also?: string[]): Promise<string[]>;
