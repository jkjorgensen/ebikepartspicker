# Sur-Ron Ultra Bee 3D Builder

Preview-only 3D bike builder prototype for `/builder/3d/ultrabee/`.
Uses self-hosted Three.js (`/builder/3d/lib/`) with Draco and Meshopt decoders ready out of the box.

## Dropping in a real Ultra Bee `.glb` scan

1. **Export & compress your `.glb` (target < 8 MB)**
   - In Blender (from your RealityScan / RealityCapture mesh):
     - Separate swappable parts into named objects/meshes (plastics, frame, fork outer tubes, fork stanchions, swingarm, front/rear rims, hubs, shock spring, and front/rear wheel groups).
     - Orient the bike with `+X` forward, `+Y` up, tires resting at `Y = 0`, centered near `X = 0, Z = 0`, scaled in meters (~1.38 m wheelbase).
     - Export as **glTF Binary (`.glb`)** with **Draco compression** enabled (or run `gltfpack -i scan.glb -o ultrabee-scan.glb -cc` for Meshopt compression).
   - Save the file to `/builder/3d/models/ultrabee-scan.glb`.

2. **Point `config.js` at the new model (one line)**
   In `/builder/3d/ultrabee/config.js`:
   ```js
   export const MODEL_CONFIG = {
     url: '/builder/3d/models/ultrabee-scan.glb',
     isPlaceholder: false,
     ...
   };
   ```

3. **Map mesh names to swap slots**
   Update `MODEL_CONFIG.slots` in `config.js` with the exact mesh names from your `.glb`:
   - `plastics`: array of mesh names for fenders, shrouds, number plate, side panels, fork guards
   - `frame`: array of mesh names for perimeter frame & subframe
   - `forkOuter`: upper fork tubes & triple clamps
   - `forkStanchion`: lower inner fork stanchions
   - `swingarm`: swingarm & linkage meshes
   - `rims` / `hubs`: wheel rim & hub meshes
   - `shockSpring`: rear shock coil spring mesh
   - `wheelFrontGroup` / `wheelRearGroup`: parent nodes for front/rear wheel size swaps (19/19, 18/21, 17/17)

   Tip: open DevTools Console on the page and run `[...window.__ub3d.viewer.meshesByName.keys()]` to list every mesh name in the loaded `.glb`.
