# RAVION STUDIO

RAVION STUDIO is an online-first, mobile-first 3D editor built as a standard HTML/CSS/JavaScript web application so it can be packaged by an Android HTML-to-APK wrapper.

## Run and package
- Open the project through an HTTPS static host (or a local web server).
- Keep internet access enabled: Three.js and its add-ons are loaded as ES modules from jsDelivr.
- For an Android wrapper, point its start page to `index.html` or the deployed HTTPS URL. Enable JavaScript, DOM storage, and file downloads in the wrapper.
- The web app manifest and service worker provide an installable shell/cache for compatible browsers. The 3D engine and external modules still need internet on a fresh install.

## Implemented foundation
- Responsive mobile/desktop editor shell
- Three.js realtime viewport and orbit/pan/zoom
- Mesh picker with cube, sphere, cylinder, cone, capsule, torus, torus knot, icosahedron, and plane geometry
- Object selection and move/rotate/scale gizmo
- Scene hierarchy with selection, rename, duplicate, and delete
- Material color, roughness, and metalness controls
- Ravion JSON project save and load, including geometry type and material settings
- Scene resource cleanup when replacing a loaded project
- Undo/redo history (up to 60 scene snapshots), including transform and material edits
- Vertex Edit Mode: tap visible mesh vertices and move the selected vertex with the transform gizmo
- Edited vertex positions and geometry indices persist in Ravion JSON projects and undo/redo snapshots
- Keyboard shortcuts: Ctrl/Cmd+Z to undo and Ctrl/Cmd+Y to redo
- Versioned service-worker cache for updated editor assets
- Binary GLB export
- Basic lights and grid controls

## Not implemented yet
Vertex editing currently supports selecting and moving individual geometry vertices. A conservative aligned-edge-chain selector and a growing set of triangle-topology tools are available; full quad-aware edge loops and a complete topology toolkit are not implemented yet. Triangle face selection, extrusion, inset, and positional vertex welding are available in limited forms described below. This is an evolving first-stage editor, not a Blender replacement. Limited triangle topology tools, a first-generation vertex-brush Sculpt mode, and multi-level Loop-style triangle subdivision are implemented. UV editing, PBR texture maps, armatures, animation timeline, physics, cloud storage, and Roblox-native RBXM/RBXL export are not implemented yet. The RAVION MCP connector is implemented separately; an optional Cloudflare Worker gateway for path-token MCP clients is documented in `cloudflare-worker/README.md`. ChatGPT availability still depends on the connected client/plan, and scene tools require an open, paired RAVION editor. Do not treat GLB as a Roblox place/model file; native Roblox export needs a dedicated tested pipeline.


### Edit selection modes
- Vertex mode: select and move a single mesh vertex.
- Edge mode: select an edge midpoint and move both endpoint vertices.
- Face mode: select a triangle centroid and move its three vertices.

Edge and face editing currently operates on the underlying triangle mesh. Face selection is triangle-based; polygon-level face editing, bevel, and full topology reconstruction are not implemented yet.


### Triangle face operations
- Extrude: offsets the selected triangle along its normal and builds three side walls.
- Inset: creates a smaller inner triangle and triangulated border inside the selected triangle.
- Delete Face: removes the selected triangle from the mesh.

These operations currently target one selected triangle at a time. They rebuild a non-indexed triangle mesh; polygon regions and edge-loop operations are not implemented yet. Positional weld is available as a whole-mesh operation, but arbitrary selected-vertex merge is not.


### Multi-face selection
- In Face mode, toggle Multi: ON to select or deselect multiple triangle markers.
- The transform gizmo moves the combined selected vertices.
- Extrude, Inset, and Delete apply to all selected triangles in one operation.
- Selection and operations remain triangle-based; connected-region topology and vertex welding are not implemented.


### Merge / Weld coincident vertices
- Weld scans the active mesh for vertices at the same position (0.0001 unit tolerance), creates one shared indexed vertex for each coincident position, and rebuilds vertex normals.
- The operation is recorded in Undo/Redo and the indexed geometry is retained in Ravion JSON projects and GLB export.
- This is positional welding across the entire mesh, not a distance-based merge of an arbitrary hand-picked vertex selection. Because vertices at matching positions are unified, hard-edge shading can become smoother after welding. UV seams and per-corner attributes are not preserved by this first implementation.


### Selected-edge bevel (first implementation)
- In Edit > Edge mode, select one edge midpoint and use Bevel.
- The operation finds triangles sharing the selected edge, clips each adjacent triangle inward by a small proportional width, and constructs a narrow raised bevel strip with connecting triangles.
- It rebuilds the mesh, recomputes normals and bounds, and records the result in Undo/Redo and project geometry data.
- This is a limited triangle-mesh edge bevel, not a configurable Blender-style bevel modifier: width/segments are fixed, complex non-manifold topology and per-corner UV/material data are not handled, and the result should be visually checked on each mesh.


### Adjustable bevel width
- The selected-edge bevel now has a width control from 0.05 to 0.35 (default 0.14).
- The strip offset is scaled from the selected edge length and capped to reduce extreme distortion on long edges.
- Width is an operation-time setting; changing the slider does not alter the mesh until Bevel is pressed.
- Multi-edge bevel and adjustable bevel segments are available in a guarded triangle-mesh implementation; robust non-manifold handling remains future work.


### Multi-edge selection
- In Edge mode, enable Multi-edge to select or deselect several edge markers.
- The transform gizmo moves the combined unique vertex set belonging to the selected edges.
- Disable Multi-edge to return to single-edge selection.
- Multi-edge selection can be combined with the conservative aligned-edge chain selector and guarded multi-edge Bevel. Triangle-mesh edge loops remain ambiguous at junctions and need explicit topology rules.


### Merge selected vertices
- In Vertex mode, enable Multi-vertex and select two or more vertex markers.
- Merge selected moves the selected vertices to their shared centroid and rewires triangle indices to one representative vertex; triangles that become degenerate are removed.
- The operation rebuilds position/index buffers, recalculates normals and bounds, and is recorded in Undo/Redo and the JSON project format.
- This implementation rebuilds position geometry; non-position vertex attributes such as UVs, colors, and custom normals are not preserved. It is not a general-purpose topology repair tool.


### Aligned edge-loop selection
- In Edge mode, select a starting edge and press Select Loop.
- The selector follows connected edges through shared geometric endpoints, choosing only a unique, nearly straight continuation (direction dot product at least 0.94). It stops at corners, branches, ties, or ambiguous topology rather than guessing.
- The resulting chain is selected as a group and can be transformed with the edit gizmo. This is a conservative aligned-edge chain selector, not a full Blender-style quad-loop algorithm; arbitrary triangulated surfaces, curved loops, and non-manifold junctions are not inferred.


### Multi-edge bevel
- The Bevel action now processes the currently selected edge markers in one geometry rebuild, using the existing adjustable width control.
- It supports multiple selected edges when no triangle contains more than one selected edge. Before changing the mesh, it checks for shared-triangle conflicts, degenerate triangles, and selected edges without matching faces; unsafe batches are rejected without applying a partial edit.
- Adjacent selected edges that meet in the same triangle must be beveled in separate operations. This is a conservative triangle-mesh bevel, not a production bevel modifier; UV seams, material boundaries, non-manifold topology, and bevel segments are not preserved or supported.
- The completed batch is recorded as one Undo/Redo step.


### Adjustable bevel segments
- Added a Segments control (1–8, default 3) alongside Bevel Width. The chosen value is read when Bevel is applied and the output label updates while sliding.
- The bevel band is generated as a sequence of evenly spaced cross-section strips with a sine-shaped normal offset profile, producing a smoother rounded-looking transition as segment count increases. Segment count 1 gives a single strip; higher values add geometry subdivisions.
- This remains a lightweight triangle-mesh approximation. It does not provide Blender's mitering, corner intersections, weighted corner normals, UV preservation, or a full non-destructive bevel modifier.


### Sculpt mode (initial vertex-brush implementation)
- Added a dedicated Sculpt toggle and six brushes: Draw, Smooth, Grab, Inflate, Flatten, and Pinch, plus adjustable Radius and Strength controls.
- Drag directly over the selected mesh to sculpt. Brush falloff is distance-based; mesh normals are recalculated after each pointer update. Smooth uses triangle adjacency, while Grab follows the pointer's world-space movement.
- Each stroke is recorded as a single Undo/Redo history step and the resulting vertex geometry is included in the existing Ravion JSON and GLB export paths.
- This is an initial vertex-displacement sculpt system, not a voxel/dyntopo sculpt engine. It does not add topology or subdivide low-resolution meshes; smoothness and detail depend on the mesh's existing vertex density. Brush behavior on highly non-uniform transforms and complex meshes still needs runtime validation.


### Loop-style mesh subdivision (first implementation)
- In Edit mode, select a mesh and press Subdivide. One level converts each valid triangle into four triangles and applies Loop-style vertex and edge-point smoothing.
- Boundary vertices use a boundary smoothing rule; interior edge points use the two adjacent triangle vertices when available. Non-manifold edges fall back to midpoint placement.
- The operation is one Undo/Redo step and the resulting position/index geometry is included in Ravion JSON projects and GLB export. Repeated presses add further levels, with a 100,000-triangle safety cap.
- This implementation rebuilds a position-only triangle mesh and welds coincident positions within 0.00001 units to infer shared topology. UV seams, material groups, custom normals, colors, skin weights, and disconnected-but-coincident shells are not preserved. It is not a full production subdivision-surface modifier; inspect results on complex or non-manifold meshes.


### Multi-level detail preparation
- Added a Subdivision Level control (1–3) to choose how many successive subdivision passes to apply. Each pass still enforces the 100,000-triangle cap before rebuilding that pass.
- Added an Add Detail action inside Sculpt mode so a selected mesh can be refined without leaving the sculpt workspace. This is uniform pre-subdivision, not dynamic topology: it refines the entire mesh rather than only the brush area, and each pass is a separate Undo/Redo step.
- Use Level 1 for a modest density increase on mobile. Higher levels grow triangle counts by roughly four times per pass, so performance depends heavily on the starting mesh.


### Local sculpt detail refinement (first implementation)
- In Sculpt mode, move the brush over the target area, then press **Detail at Brush** to refine nearby triangles only.
- Triangles are selected by their world-space centroid distance from the most recent brush hit and a minimum edge-length threshold based on the current brush radius. Each selected triangle is split into four using edge midpoints; triangles outside the brush region are retained.
- The operation is one Undo/Redo step, recalculates normals and bounds, and remains compatible with Ravion JSON geometry and GLB export. A 100,000-triangle safety cap rejects an operation before replacing the mesh.
- This is a manual local refinement action, not continuously adaptive Dynamic Topology. It uses triangle centroids rather than exact brush/triangle intersection, and rebuilds position-only geometry; UVs, colors, material groups, skin weights, and custom normals are not preserved. Inspect results on complex meshes.


### Automatic brush-driven sculpt detail (experimental)
- The Sculpt panel now has **Auto Detail** and a **Size** control. When enabled, moving the sculpt brush refines nearby large triangles automatically, before the active sculpt brush deforms them.
- Refinement is local to triangles whose world-space centroid is inside the brush radius and whose longest edge exceeds the selected radius multiplier. Each pass is capped at 300 triangle splits; a stroke is capped at 2,500 splits and the mesh at 50,000 triangles for mobile safety. Refinement checks are spaced by brush movement to limit repeated work.
- The whole sculpt stroke remains a single Undo/Redo step. Disable Auto Detail for existing manual sculpt behavior.
- This is experimental adaptive triangle splitting, not Blender-equivalent Dynamic Topology or a full remesher. It uses centroid tests, does not collapse overly small edges, and rebuilds position-only non-indexed geometry. UVs, colors, material groups, skin weights, and custom normals are not preserved. Performance and visual quality still require real-device testing.


### Experimental voxel surface rebuild
- Sculpt mode includes **Voxel Surface** with a resolution control (12–48 cells across the longest local bounding-box axis). The tool samples triangle surfaces into a bounded voxel grid and emits exposed voxel faces, replacing the selected mesh with a block-style surface approximation.
- It rejects oversized grids, more than 50,000 occupied cells, and output above 100,000 triangles. The operation is one Undo/Redo step and the rebuilt position geometry can be saved to a Ravion project or exported as GLB.
- This is a surface-shell voxel approximation, not a watertight solid voxel remesher or marching-cubes implementation. It does not fill enclosed volume, guarantee manifold topology, or preserve UVs, colors, material groups, skin weights, or custom normals. Expect blocky results; use a higher resolution for smaller voxels, within mobile limits. Real-device performance and visual validation are still required.


### Surface smoothing
- Sculpt mode adds **Smooth Surface** with 1–5 passes. It welds coincident triangle corners into a shared indexed mesh, builds vertex adjacency, then applies bounded Laplacian smoothing while keeping detected open-boundary vertices fixed.
- The operation is one Undo/Redo step and updates normals and bounds. It is useful for softening the blocky voxel-shell result, but it is not a curvature-flow or volume-preserving smoother; repeated passes can shrink rounded forms and reduce sharp detail. UVs, colors, material groups, skin weights, and custom normals are not preserved. Meshes above the safety limit are rejected.


### Mirror and symmetry
- The **Mirror** control opens a panel with X/Y/Z local-axis choices. **Apply Mirror** clips each triangle against the positive half-space of the selected local axis, triangulates the clipped polygons, then reflects that half across the object's local origin plane with reversed triangle winding.
- Coincident seam positions are shared in the generated indexed geometry. The operation replaces the selected mesh and is a single Undo/Redo step; it also rebuilds Edit-mode markers.
- This is a destructive, one-time symmetry operation, not a live non-destructive modifier. It does not keep a mirrored editing relationship after application. The plane is the object's local coordinate zero; move the mesh vertices or object origin before applying if a different symmetry plane is needed. UVs, colors, material groups, skin weights, and custom normals are not preserved. Triangle clipping and output size are guarded by safety limits.


### Material Studio · PBR controls
- Adds material presets for Plastic, Metal, Gold, Rubber, Glass, and Emissive/Glow, plus editable emissive color/intensity and opacity controls.
- Material state (base color, roughness, metalness, emissive color/intensity, opacity) is included in project JSON and Undo/Redo snapshots, and is passed through the GLB exporter via Three.js standard material support.
- Opacity below 1 enables standard alpha transparency and disables depth writing for the selected material. Glass appearance still depends on scene lighting and environment; this does not create physical refraction or a transmission shader. Emissive materials do not illuminate other objects without additional lighting/rendering support.


### Texture Studio · procedural PBR maps
- Adds a texture resolution selector (64, 128, 256), **Generate 4 Texture Maps**, and **Clear Texture Maps** controls.
- Generates canvas-based Base Color, Roughness, Metallic, and Normal PNG maps and assigns them to the selected Three.js standard material as actual textures. Base Color uses sRGB; data maps use linear/no-color-space handling.
- Texture PNG data URLs are included in project JSON and history snapshots. Loading a project restores maps asynchronously; GLB export uses the assigned Three.js material maps.
- These are lightweight procedural noise/detail maps, not a full texture-painting system or scanned materials. Normal maps are subtle noise-based approximations. No UV unwrap/editor or texture painting tools are included yet. Larger maps increase project JSON size and memory use.


### UV Editor · initial mapping tools
- Adds a 2D UV layout preview that draws the selected mesh's actual UV triangles and reports triangle/UV vertex counts.
- Supports planar XY, planar ZY, planar XZ, normal-based box projection, and spherical projection. U/V scale and offset are applied when generating UV coordinates.
- UV attributes and mapping settings are serialized into Ravion JSON, restored by project loading and undo/redo, and remain part of the mesh for GLB export.
- Current limitations: this is a projection-and-inspection editor, not a full interactive UV unwrap/seam/pin/relax workspace. Box projection does not split UV seams per face, and existing geometry operations that rebuild position-only buffers may discard UVs.


### Rigging Studio · initial biped rig
- Adds a generated biped skeleton (Root, Pelvis, Spine, Chest, Neck, Head, shoulders, elbows, hands, hips, knees, feet) sized from the selected mesh bounds.
- Converts the selected mesh to a Three.js SkinnedMesh, creates four influence skinIndex/skinWeight attributes per vertex using inverse-distance proximity to bone positions, and binds a real Skeleton.
- Displays a SkeletonHelper overlay, supports selecting bones and rotating them on X/Y/Z axes, and stores rig hierarchy/pose data in project JSON and undo/redo snapshots. Project loading rebuilds the skinning data; GLB export clones SkinnedMeshes with SkeletonUtils to preserve skeleton relationships.
- Supports removing the rig while keeping the mesh, and duplicating rigged meshes.
- Limitations: this is a generic auto-biped and approximate proximity weighting, not a humanoid/dragon-specific autorigger, manual weight painting, IK, constraints, retargeting, animation clips, or production deformation cleanup. Arbitrary meshes may deform poorly; test the rig on suitable character geometry.


### Animation Studio · keyframe timeline
- Adds a frame timeline with FPS/duration settings, keyframe capture, Play/Pause and Stop controls, and a canvas track showing keyframe markers.
- A keyframe stores object position, quaternion rotation, scale, and (for SkinnedMeshes) every bone's local quaternion. Playback interpolates object transforms and bone rotations between surrounding keys.
- Animation data is included in Ravion JSON project saves and undo/redo snapshots. Scrubbing the frame slider previews the interpolated pose.
- Keyframes can be replaced at the current frame or deleted with Delete Key. The timeline playhead updates while scrubbing and playback runs.
- Current limitations: this is an initial single-object timeline with transform and skeletal pose keys; it does not yet support multiple animation tracks, key editing/deletion, IK, constraints, interpolation curves, audio sync, or GLB animation export. Runtime validation on Android and actual imported character rigs is still required.


### GLB skeletal and transform animation export
- GLB export now builds glTF animation clips from each scene object's saved Ravion keyframes and passes those clips to Three.js GLTFExporter.
- Exports object translation, quaternion rotation and scale tracks; for SkinnedMeshes it also exports local quaternion tracks for rig bones. Track times are converted from frames to seconds using each object's FPS.
- The export dialog labels the action as GLB + Animations, and the Animation Studio displays a scene-wide animation-library summary.
- Export skips objects with fewer than two keyframes. Runtime import validation in Blender, glTF viewers and Roblox Studio is still required; exporter compatibility and rig deformation should be checked against real target assets before treating the output as production-ready.


### Texture Studio · imported PBR maps
- Expands procedural map generation to five channels: Base Color, Roughness, Metallic, Normal and Height/Bump.
- Adds per-channel image import for PNG, JPEG and WebP (8 MB maximum), an active-map preview, individual PNG export, and independent U/V texture repeat controls.
- Imported image data is stored as data URLs in the object's existing texture metadata so Ravion JSON save/load and GLB material export can retain supported maps. Texture repeat values are also restored with map data.
- Height images use Three.js bumpMap with a conservative bumpScale; this is not a true displacement or tessellation system. The generated maps remain procedural approximations, and target-app import/runtime testing is still required.


### Lighting & Render Studio · realtime controls
- Adds adjustable exposure, ambient/key/fill light intensity, ACES Filmic/Neutral/Linear tone mapping, background color, camera field of view, shadow toggle, floor visibility and grid visibility.
- Enables the renderer shadow map and configures the main directional light to cast shadows. Meshes already marked to cast and receive shadows now use the realtime shadow pipeline.
- Adds viewport PNG capture through the WebGL canvas. The current output is a screenshot of the realtime viewport, not a path-traced/offline render.
- Render settings are included in Ravion JSON project data and restored when loading projects or using undo/redo.
- Limitations: no HDRI/environment-map browser, no offline/path-tracing renderer, no multi-camera system, no light-object hierarchy/editor, and no render queue. Shadow quality and performance vary by mobile GPU; validate on target Android devices.


### Camera Studio · view presets and saved viewpoints
- Adds viewport-accessible Front, Back, Left, Right, Top, Bottom and Perspective camera orientations, plus Focus Selected to frame the active mesh.
- Users can save custom camera viewpoints and restore them by selecting their saved-view number. Saved viewpoints are stored in the Ravion JSON project and included in undo/redo snapshots.
- Current camera position, orbit target and field of view are persisted when saving/loading projects.
- This is a single perspective camera with reusable view states, not a multi-camera rig, orthographic projection system, camera animation editor or cinematic render pipeline. Mobile viewport interaction and framing still require device testing.


### Scene Hierarchy · collections, visibility and selection
- Adds collection labels to organize meshes into named groups without changing mesh transforms or geometry. Selected meshes can be assigned to a named collection.
- Adds per-object visibility toggles and transform locks in the hierarchy. Locked meshes are excluded from viewport picking and cannot be attached to the transform gizmo through normal selection.
- Adds multi-selection checkboxes in the hierarchy and Shift-tap selection in the viewport, plus batch hide/show and delete actions.
- Collection, visibility and lock metadata are serialized in Ravion JSON and restored during project load and undo/redo.
- Limitations: collections are organizational labels rather than transform-parenting Groups; multi-selection currently supports batch organization/visibility/deletion, not a shared multi-object transform gizmo. Confirm multi-touch/Shift-key behavior on target devices.


### Mesh Modeling · adjustable face operations
- Extrude selected triangle faces using an adjustable normal offset from 0.01 to 3.00 scene units.
- Inset selected triangle faces using an adjustable center interpolation amount from 0.05 to 0.85.
- Both controls support multi-face selection and apply destructive geometry edits recorded in the existing project undo/redo history.
- The current face editor operates on triangle faces; inset is a triangle-based approximation rather than a full polygon inset with corner-aware topology. The extrude operation creates side triangles for each selected triangle and does not weld adjacent selected-face boundaries into a single region. Inspect results on complex meshes before relying on them for production assets.


### Mesh Topology · diagnostic inspection
- Adds an Analyze Mesh action in Edit Mode. It reports vertex and triangle counts, open boundary edges, non-manifold edges (used by more than two triangles), degenerate triangles, duplicate triangles, isolated vertices and invalid position/index references.
- The report is read-only: it does not alter mesh geometry, UVs, materials, rigging, animation or project history.
- Topology is evaluated from triangle data and positions rounded to five decimal places. This is a practical diagnostic, not a complete manifold/watertightness proof; normals, self-intersections, shell orientation and material boundaries are not validated.


### Mesh Repair Studio
- Adds separate Remove Duplicates and Remove Degenerate actions. They rebuild triangle buffers while retaining supported per-vertex attributes (including UVs, colors, normals and skin attributes) and restore material groups in triangle order.
- Repairs are destructive geometry edits but are recorded in Undo/Redo history. Invalid triangles with bad indices or non-finite positions are also discarded during either repair pass.
- This is triangle-buffer cleanup, not a complete mesh-healing system. It does not close boundary holes, resolve self-intersections, orient shells, merge disconnected components, or guarantee watertight output. Custom interleaved attributes and morph targets are not preserved by this pass.


### Mesh Optimization Studio · indexed buffer optimization
- Adds Optimize Buffers in Edit Mode. It converts repeated per-corner vertex records into a compact indexed BufferGeometry by matching the complete set of supported vertex-attribute values. This can reduce duplicated vertex storage without intentionally changing triangle positions or attribute seams.
- Material groups and supported per-vertex attributes are copied. The operation is recorded in Undo/Redo and refreshes Edit Mode markers.
- This is buffer deduplication, not polygon decimation: triangle count is unchanged. Morph targets are rejected, and custom interleaved attributes are not included. It does not guarantee a smaller result for already-indexed meshes.


### Polygon Reduction · vertex-cluster simplification
- Adds a 10–80% target reduction control and Reduce Polygons action. It spatially clusters nearby vertices, removes collapsed and duplicate triangles, rebuilds normals and retains supported vertex attributes/material groups.
- The displayed reduction is the actual triangle-count change, which can differ from the requested target because topology and attribute seams constrain safe merges. This is a fast vertex-clustering approximation, not a curvature-aware edge-collapse/QEM decimator; visible shape changes are possible.
- Skinned meshes, morph targets and interleaved attributes are deliberately rejected. The operation is destructive but recorded in Undo/Redo. Review the result and keep a project copy before reducing important assets.


### Roblox Readiness Inspector
- Adds Roblox Check to inspect the selected mesh, or all visible scene meshes when nothing is selected. Reports part count, vertices, triangles, material slots, transparent meshes, skinned meshes, meshes without UVs, large meshes and an approximate geometry-buffer memory footprint.
- Flags are advisory only. Counts and byte estimates are derived from current in-memory Three.js geometry buffers; they are not Roblox import-limit validation, final GLB file size, physics cost, draw-call profiling, or a guarantee of successful Studio import. Verify exports in Roblox Studio before shipping.


### RAVION Agent Tool API · browser-agent integration foundation
- Adds a documented, schema-limited JavaScript tool API exposed as `window.ravionAgent`, with scene inspection, primitive creation, object selection, object transforms, basic PBR material edits and camera presets.
- When the browser exposes the experimental WebMCP `document.modelContext.registerTool` API, the same six tools are registered for compatible in-browser agents. Registration is progressive enhancement and is not required for the editor to run.
- The API performs real operations on the existing Three.js scene and records supported edits in the existing Undo/Redo history. It does not execute arbitrary JavaScript and does not expose destructive deletion or project overwrite actions.
- Important connection limitation: this is a browser-agent tool surface, not a direct ChatGPT session link. ChatGPT currently does not consume WebMCP tools from an Android Chrome tab, and custom remote MCP connections in ChatGPT are restricted by OpenAI's current plan/platform requirements. No AI model, API key, or internal chatbot is included.
- Compatible browser agents must explicitly support WebMCP and the browser must expose `document.modelContext`. If unavailable, the normal editor remains functional and the bridge panel reports that status.


### Multi-part Agent Build Plans
- Adds `create_mesh_plan`, allowing a compatible browser agent to assemble a named model from 1–80 supported primitive meshes in one validated operation.
- Each part supports position, Euler rotation, scale, color, roughness and metalness. Inputs are validated before scene changes; duplicate names, unsupported geometry, malformed vectors and invalid material values are rejected.
- Successful plans are committed as one Undo/Redo history step. This is a procedural multi-part assembly foundation, not sculpted organic topology or automatic high-detail mesh generation.
- WebMCP registration follows the current Chrome API: `AbortSignal` is passed as the second `registerTool(tool, options)` argument, registration promises are collected with `Promise.allSettled`, and `waitForToolsUntil()` is used when available. Tool execution returns JSON-serializable values directly.


### Custom Mesh Agent Tool
- Adds `create_custom_mesh` to the browser-agent tool surface. It creates a real Three.js BufferGeometry from explicit XYZ vertex positions, optional triangle indices, and optional per-vertex UV coordinates.
- Input is validated before scene mutation: 3–3,000 vertices, at most 6,000 triangles, finite coordinates, triangle-aligned index lists, in-range indices, UV count matching vertices, unique object name, valid transforms, and bounded PBR values.
- The mesh is created in the existing scene with computed vertex normals and bounds, and the operation is recorded in Undo/Redo. This is a triangle-mesh construction API, not an automatic sculpting or remeshing engine; callers must supply the geometry.


### Procedural Geometry Toolkit
- Adds `create_tube_mesh`: builds a real indexed TubeGeometry along 2–80 finite 3D control points using a Catmull-Rom curve, with validated radius, radial/tubular segment counts and optional closed loop.
- Adds `create_extruded_profile`: converts a 3–100 point 2D XY polygon into a solid Z-depth mesh using Three.js ExtrudeGeometry. Supports depth and 1–8 extrusion steps; bevel is intentionally disabled for predictable mobile geometry budgets.
- Both tools validate names, coordinates, transforms and PBR values before scene changes, enforce geometry budgets, compute bounds, and record one Undo/Redo step.
- Polygon self-intersection is not currently detected; use simple non-self-intersecting profiles. These are geometry construction tools, not automatic character/dragon generators or a direct ChatGPT connection.


### Loft Surface Builder
- Adds `create_loft_surface`, which joins 2–20 ordered 3D cross-section rings. Each ring must contain the same 3–32 finite XYZ points; adjacent rings are connected into indexed triangles.
- Supports open or closed cross-section loops, position/rotation, and basic PBR material settings. The generated mesh is bounded to 640 vertices and 1,216 triangles and is stored as a normal editable scene mesh with one Undo/Redo step.
- This first version creates the connecting surface only: end caps are not generated, profile correspondence/order must be consistent between sections, and self-intersection or surface-fold detection is not implemented. Inspect normals and topology on complex profiles.


### Parametric Wing Builder
- Adds `create_wing_mesh` for a swept, tapered 3D wing with configurable span, root/tip chord, camber, thickness, and mesh resolution. Upper and lower surfaces are triangulated and joined along leading/trailing edges and spanwise end edges.
- Generates a static editable mesh; it is a general stylized aerodynamic wing form, not a validated aircraft airfoil or structurally accurate part. Root/tip closure and normals should be visually checked for the intended shape.

### Mesh Deformation
- Adds `deform_mesh` for an existing unlocked static mesh, with twist, taper, bulge, and wave operations along local Y. The tool records one undo snapshot and recomputes normals and bounds.
- Skinned meshes, morph targets, and interleaved position buffers are rejected. Deformation changes vertex positions directly; it is not a live modifier stack and cannot be adjusted after the operation except by Undo or another edit.


### Procedural Dragon Body
- Adds `create_dragon_body`: a capped organic tube mesh following a 3D Catmull–Rom spine, with a radius profile that tapers or expands from neck through torso to tail.
- Controls include 3–32 spine points, matching radius values, 8–64 longitudinal sections, 6–24 radial segments, width/height scaling, position and PBR material settings. The generated static mesh is capped at both ends and is editable as a standard scene mesh.
- This builds a continuous body/neck/tail base only. It does not generate a dragon head, legs, scales, spikes, wing joints, skeleton, or animation. Check the end-cap normals and shape in the viewport for unusual spine directions.


### General Surface Grid Builder
- Adds `create_surface_grid`, a domain-neutral tool for building a rectangular 3D surface from rows of XYZ control points. Useful for terrain patches, architectural panels, cloth-like surfaces, vehicle body panels, and organic forms.
- Accepts 2–32 rows and 2–32 points per row, requiring consistent row lengths. Creates indexed triangles, supports position/rotation and PBR material settings, optional double-sided rendering, and one undo snapshot.
- Produces an open surface without thickness or side walls. It does not automatically smooth, unwrap UVs, close boundaries, or detect folded/self-intersecting grids. Review triangle winding and normals for the chosen point order.


### Solidify Surface Tool
- Adds `solidify_mesh` for open static triangle surfaces. It builds offset front/back shells and stitches boundary edges into side walls, creating actual thickness. The original mesh is retained but hidden; the new mesh is a separate editable object.
- Supports thickness, offset, and PBR material settings. Requires an open surface with clean boundary edges; closed meshes are rejected. Skinned meshes, morph targets, interleaved position buffers and non-manifold boundaries are not supported. UVs and custom per-vertex attributes are not transferred in this first version.


### Bridge Boundary Loops
- Adds `bridge_boundary_loops` to connect two closed open-boundary loops on one static mesh with a quad strip (two triangles per segment). The source is retained but hidden; the bridged result is a separate editable mesh.
- The selected loops must each form a closed manifold boundary and have equal vertex counts. Loop indexes are zero-based in detected traversal order. Skinned meshes, morph targets, interleaved positions, open chains, branching boundaries, and unequal loop sizes are not supported. UVs and custom per-vertex attributes are not transferred in this first version.


### Agent Mesh Subdivision Tool
- Adds `subdivide_mesh` to the RAVION agent API. It applies one or two levels of the editor's existing triangle-subdivision routine to a named unlocked static mesh and records the edit in Undo/Redo.
- The operation refines every triangle into four smaller triangles per level and applies boundary-aware smoothing to the generated vertex positions. A 100,000-triangle output safety limit is checked before editing.
- This is triangle subdivision, not a true quad-based Loop Cut/edge-ring insertion tool. It rebuilds position-only geometry, so UVs, colors, skin data, custom attributes and material groups are not preserved. Skinned and morph-target meshes are rejected.


### Agent Mesh Topology Inspection
- Adds the read-only `inspect_mesh_topology` tool. It reports unique position vertices, triangle count, unique edges, boundary edges, and non-manifold edges, including a bounded list of edge endpoints and lengths in local coordinates.
- Edge identity is inferred by rounding local positions to five decimal places. The report is diagnostic only; it does not prove watertightness or identify reliable quad edge loops, and it does not modify the mesh.


### Agent Boundary Loop Tracing
- Adds the read-only `trace_boundary_loops` tool. It walks boundary edges into ordered closed loops and reports loop index, vertex count, perimeter, and local-space vertex coordinates.
- Output is bounded to 100 loops and 500 vertices per loop by request limits. Branching boundaries and non-manifold edges are reported or rejected as ambiguous.
- This traces only open boundary loops. It does not discover interior quad edge loops or perform an Edge Slide/Loop Cut operation.


### Agent Edge Slide Tool
- Adds `edge_slide` for controlled movement of individual unique-position vertices along explicitly specified adjacent mesh edges. Each slide uses source vertex index, adjacent target vertex index, and a factor from -1 to 1.
- Supports up to 200 slide operations in one undoable action, validates edge adjacency, updates coincident duplicate vertex records, and recomputes normals and bounds.
- This is a vertex-along-edge slide primitive, not a full connected Blender-style edge-loop slide. It preserves existing vertex attributes by changing only positions, but UV seams and hard-normal duplicates sharing a position move together.
- Skinned and morph-target meshes are rejected; vertex indices are geometry-buffer indices and should be obtained from the current mesh data, not assumed stable after topology edits.


### Agent Quad Edge Loop Tracing
- Adds the read-only `trace_quad_edge_loop` tool. Supply a mesh name and two vertex-buffer indices that form a seed edge. The tool attempts to infer quads from adjacent nearly coplanar triangle pairs, then follows opposite edges across neighboring inferred quads.
- Returns ordered candidate edge segments, local-space endpoints, inferred quad count, and per-direction stop reasons. Output is bounded to 500 edges.
- This is best-effort inference, not a full polygon/quad topology system. Curved triangulated surfaces, poles, n-gons, and irregular topology may stop or branch. It does not modify geometry or perform Loop Cut.

- Edge-loop trace results now include `bufferIndices` alongside canonical vertex IDs. Pass these position-buffer indices to `edge_slide`; canonical IDs are for topology reporting only.


### Loop Cut Preview
- Adds the read-only `preview_quad_loop_cut` Agent tool. It reuses inferred quad-loop tracing and returns candidate cut segments joining the midpoints of consecutive opposite quad edges.
- It validates that each span has four distinct canonical vertices and reports skipped spans and truncation warnings.
- This is a geometric preview only: it does not split triangles, create new vertices, or modify UV/material data. Actual insertion still requires a separate triangle-splitting and attribute-interpolation implementation.


### Insert Quad Loop Cut (experimental)
- Adds the mutating Agent tool `insert_quad_loop_cut`. It traces the inferred quad strip, finds a compatible coplanar source-triangle pair for each span (including interior manifold edges shared by neighboring quads), intersects the midpoint-to-midpoint cut with their shared diagonal, and replaces each eligible triangle with three triangles.
- It rebuilds a non-indexed BufferGeometry, preserves supported per-vertex attributes by linear interpolation (including normalized input attributes), normalizes interpolated normals/tangents, and reconstructs material groups. It refuses meshes containing degenerate/collapsed triangles rather than silently dropping them. The original mesh is modified in place and the operation is undoable.
- This is a destructive best-effort triangle-mesh operation, not a general Blender Loop Cut. It only handles inferred nearly planar triangle-pair quads; rejects skinned, morph-target and interleaved-attribute meshes. Inspect the preview first and save a project copy before using it on important assets.


### Destructive Inferred Quad Loop Cut
- The Agent tool `insert_quad_loop_cut` traces an inferred quad strip, finds each cut intersection with the shared diagonal, splits the two triangles per span, and rebuilds non-indexed triangle geometry.
- It interpolates supported per-vertex attributes (including UVs) and preserves material groups. Skinned, morph-target, interleaved, degenerate, and irregularly paired geometry is rejected or skipped with diagnostics.
- Undo history is recorded before replacing the source geometry. This remains a best-effort triangle-mesh approximation, not a general polygon Loop Cut.

- Loop Cut face-pair selection was corrected to search all triangles incident to each traced edge and select the compatible coplanar pair. This supports interior strip edges that have two incident triangles, rather than incorrectly requiring every traced edge to be a boundary edge.


### Viewport Loop Cut Controls
- In Edit Mode, switch to Edge selection and tap exactly one edge marker. Use `Loop Cut Preview` to draw the inferred cut path in cyan directly on the selected mesh. Use `Insert Loop Cut` to apply the existing experimental insertion tool after a confirmation prompt. `Clear Preview` removes the overlay.
- The viewport controls reuse the same Agent tool operations and limitations. A preview is not guaranteed to be insertable; inspect the returned result and save a project copy before destructive insertion.

- Preview cleanup now removes the overlay from its actual parent mesh, even if the active selection changes. Changing the selected edge or selection mode clears stale preview geometry. Viewport toasts report preview warnings and insertion spans that were skipped.

- Loop Cut viewport selection now passes the exact endpoint buffer indices captured when the edge marker is built, rather than searching the position buffer again by rounded coordinates. This avoids accidentally choosing a different coincident vertex record at UV seams or duplicated triangle corners.


### Live Mesh Geometry Self-Test
- The Agent Bridge panel includes a `Run Mesh Self-Test` action. It creates a temporary two-triangle planar quad, exercises the production quad-loop trace, preview and insertion functions, verifies the expected triangle count and finite non-degenerate output, checks invalid seed rejection, then removes the fixture and restores the previous undo history.
- The suite also checks one subdivision level (fourfold triangle count and finite output) and a wave deformation that must change vertex positions. These are in-app smoke tests of the current production functions, not a full test suite for all geometry operations or a substitute for Android browser testing.


### Edit Mode Multi-Selection Feedback
- Vertex, edge and face markers now use per-marker colors. Selected elements are highlighted in white while unselected markers retain their mode color.
- Selection colors update immediately when tapping markers, toggling multi-selection, and clearing the current selection. The existing selection sets remain the source of truth; this is visual feedback only and does not change mesh topology or selection semantics.


### Edit Mode Transform Controls
- Multi-selected vertices, edges and faces can now be manipulated with Move, Rotate and Scale gizmo modes.
- The edit transform applies the gizmo's world-space matrix delta to each selected vertex, then converts the result back to mesh-local coordinates. This supports rotation and scaling around the active selection pivot instead of incorrectly treating every gizmo change as translation.
- Transform controls are available only when an edit selection is active. Geometry bounds and normals are refreshed after edits. Pivot configuration and median/individual origins are not yet implemented.


### Edit Transform Pivot
- Added Median and 3D Cursor pivot modes for selected edit geometry.
- Median uses the average of selected geometry buffer positions; Cursor uses a world-space 3D cursor position. The Cursor to Selection action places that cursor at the current selection median.
- Rotation and scale use the chosen pivot because the transform gizmo is positioned there before the world-matrix delta is applied.
- Individual Origins is not exposed yet: it requires per-island/per-face transform grouping rather than the single shared gizmo used by the current edit transform pipeline.
