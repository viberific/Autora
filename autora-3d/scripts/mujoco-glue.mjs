/**
 * The physics engine's glue (@mujoco/mujoco's mujoco.js) writes its small calling functions as text and has the browser read
 * them (`new Function`), which the page's Content-Security-Policy forbids (server/caddesk.ts, serveCad: only 'wasm-unsafe-eval').
 * The policy stays as it is; the glue is changed as it is bundled: the two places that did it get the same functions written
 * out. This is what Emscripten itself makes of them with DYNAMIC_EXECUTION=0. A version whose glue looks different stops the
 * build here, rather than the physics in the browser.
 */
const SWAPS = [
  // What a call from the page into the engine goes through.
  [
    'let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);var invokerFn=new Function(...args,invokerFnBody)(...closureArgs);',
    `var invokerFn=function(...given){
      checkArgCount(given.length,minArgs,expectedArgCount,humanName,throwBindingError);
      var destructors=needsDestructorStack?[]:null;
      var wired=[];
      if(isClassMethodFunc)wired.push(argTypes[1].toWireType(destructors,this));
      for(var i=0;i<expectedArgCount;++i)wired.push(argTypes[i+2].toWireType(destructors,given[i]));
      var rv=cppInvokerFunc(cppTargetFunc,...wired);
      if(needsDestructorStack)runDestructors(destructors);
      else for(var i=0;i<wired.length;++i){var type=argTypes[i+(isClassMethodFunc?1:2)];if(type.destructorFunction!==null)type.destructorFunction(wired[i])}
      if(returns)return argTypes[0].fromWireType(rv);
    };`,
  ],
  // What a call from the engine to something of the page's goes through.
  [
    'var invokerFunction=new Function(...params,functionBody)(...args);',
    `var invokerFunction=function(obj,func,destructorsRef,at){
      var given=[];
      for(var i=0,offset=0;i<argCount;++i){given.push(types[i].readValueFromPointer(at+offset));offset+=types[i].argPackAdvance}
      var rv=kind===1?new func(...given):kind===0?func.call(obj,...given):func.call(...given);
      if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv);
    };`,
  ],
];

/** The glue with its functions written out. */
export function plainGlue(code) {
  let out = code;
  for (const [from, to] of SWAPS) {
    if (out.split(from).length !== 2) throw new Error('@mujoco/mujoco has changed how it calls the engine: look at autora-3d/scripts/mujoco-glue.mjs');
    out = out.replace(from, () => to);
  }
  return out;
}

/** The same, as a step of the page's build. */
export const mujocoGlue = () => ({
  name: 'mujoco-glue',
  enforce: 'pre',
  transform: (code, id) => (/@mujoco\/mujoco\/mujoco\.js/.test(id) ? { code: plainGlue(code), map: null } : null),
});
