# Introduction

Render **MIL-STD-2525E, FM 1-02.2 and APP-06 tactical graphics** (axis-of-advance arrows, phase lines, mission tasks, range fans, boundaries) as plain **GeoJSON**.

Describe a graphic by adding a `tacticalGraphic` object to any GeoJSON feature's `properties`. Call one function. Get GeoJSON back. Draw it with OpenLayers, MapLibre, or anything else that reads GeoJSON.

This library complements the single-point unit symbol libraries, [@zaes/military-symbols](https://www.zaes.com/docs/military-symbols/) and [milsymbol](https://github.com/spatialillusions/milsymbol). Tactical Graphics handles the multi-point geometries they don't: arrows that bend along a drawn path, corridors with parallel rails, arcs and fans sized in meters.

**[▶ Try the live demo](https://zaes-code.github.io/tactical-graphics/)** — draw any graphic, edit its handles, and set its amplifiers in the browser. No install, no sign-up.

**324 graphics** are implemented and verified today, covering **337 doctrinal variants**, across 21 APP-06 entities — see [Supported graphics](/guide/graphics#supported-graphics) for the full catalog, and [Upcoming graphics](/guide/graphics#upcoming-graphics) for what's next. Release history is in the [changelog](https://github.com/zaes-code/tactical-graphics/blob/develop/CHANGELOG.md).

<video class="hero-clip" autoplay muted loop playsinline poster="/images/hero-poster.jpg" aria-label="An illustrative Bastogne, December 1944 overlay drawn step by step: German axes of advance and the encirclement, the defensive line and battle positions, a howitzer range ring, target areas, an air corridor and drop zone, and the relief attack from the south, then a flight out to all 324 graphics drawn at once.">
  <source src="/images/hero.mp4" type="video/mp4">
</video>

<style>
.hero-clip { display: block; width: 100%; border-radius: 10px; }
</style>

*An illustrative Bastogne, December 1944 overlay, drawn by the demo app from one GeoJSON file: axes of advance, an encirclement, battle positions, a howitzer range ring, target areas, obstacles, an air corridor and drop zone, phase lines and an objective. The colors come from the library's palette config; the darkened map and the glow are styling on the host page. It is not a historical reconstruction. The camera then pulls out to the demo's sample sweep, every graphic drawn at once, which is also on the [Graphics](/guide/graphics) page.*
