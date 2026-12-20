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
- Cube, sphere, cylinder, and torus creation
- Object selection and move/rotate/scale gizmo
- Scene hierarchy with selection, rename, duplicate, and delete
- Material color, roughness, and metalness controls
- Ravion JSON project save and load (long-press New to open a project)
- Binary GLB export
- Basic lights and grid controls

## Not implemented yet
This is an evolving first-stage editor, not a Blender replacement. Editable mesh topology, sculpting, UV editing, PBR texture maps, armatures, animation timeline, physics, cloud storage, Roblox-native RBXM/RBXL export, and the ChatGPT-to-app MCP bridge are not implemented yet. Do not treat GLB as a Roblox place/model file; native Roblox export needs a dedicated tested pipeline.
