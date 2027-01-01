/**
 * Written by scripts/sync-autora-3d.mjs from autora-3d/: not by hand.
 */

/** The calls that only read the model and change nothing: what planning may run. */
export const CAD_LOOKS: ReadonlySet<string> = new Set([
  "cad_scene_get", "cad_scene_view", "cad_shape_get", "cad_shape_faces", "cad_shape_edges", "cad_shape_measure", "cad_library_list", "cad_library_thumbnail", "cad_library_export", "cad_physics_get", "cad_physics_try", "cad_physics_load", "cad_physics_heat", "cad_circuit_get", "cad_circuit_run", "cad_rig_get", "cad_doc_get", "cad_history_log", "cad_design_get", "cad_design_run", "cad_design_calculate",
]);
