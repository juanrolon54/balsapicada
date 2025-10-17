![](/gifs/physics_based.gif)

# BalsaPicada: The engine
A respectable typescript voxel engine, physics based and procedural.

### **[Play it now here!](https://balsapicada.pages.dev)**


## Features
Some of the respectable features of the engine are:

### Blazingly Fast
You have like 1s from clicking the link above to start breaking blocks (even on mobile!).

![](/gifs/blazingly_fast.gif)

### Heavily Physics Based
Is no surprise this is a selling point. But really, there are no compromises, the physics are backed by the general purpose Rapier.js physics engine.

![](/gifs/heavily_physics_based.gif)

### Isomorphic building 
I believe "isomorphic" is the correct term, but what this basically means is that breaking and placing blocks in static and detached grids has no difference, and that you can build off of anything that is a grid (that is, everything in this engine). Kinda like Teardown methods of destruction, Minecraft procedural-ness and SpaceEngineers vehicle building.

![](/gifs/isomorphic_building.gif)

### Static and Dynamic Lights
We have the regular baked in voxel lighting, with day and night cycles, plus some sweet point light action.

![](/gifs/dynamic_lights.gif)

### Buoyancy simulation
Yes, exactly what you're thinking. Whatever you build, will float accordingly (if it can float, that is).

![](/gifs/fully_simulated_buoyancy.gif)

### Per block buoyancy
Blocks do differ in density and "buoyancy likeness", so you're free to experiment and balance ships properly.

![](/gifs/per_block_buoyancy.gif)

### Vertical slabs (or general block rotation)
You can place any block in any rotation, for convenience the exception to this are slabs. When placing a slab on a slab, the game will try to keep the same rotation.

![](/gifs/vertical_slabs.gif)

### And other stuff i'm very likely forgetting
Yeah not gonna sugar coat it, you can figure it out yourself. Like that every block has 4 texture variations, so the game never feels repetitive and thus more artistic. Or that the icons are procedurally generated, and you can drag and drop them (harder to do than it seems). Or that this can be played in a low-end smartphone with no problems.

Or that you're in actual first person, and can see your body, and the animations are also done procedurally (yes, they're cartoonishly simple, don't mention it).

## What's next?
Great question.
- Clean the damn code.
- Optimize for instancing of custom 3d models (to add decorations, tools, items, grass, whatever that looks bad as a block).
- Add actual game mechanics.
- Work on world generation.
- Work on rewarding progression.
- Add multiplayer via WebRTC.
- Profit (i guess).

## Debug
To debug (see framerate, frametimes, etc). Just write on the browser devtool console:
```js
localStorage.debug = true
```
And you're golden.