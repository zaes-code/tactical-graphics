---
layout: home

hero:
  name: Tactical Graphics
  text: FM 1-02.2 / APP-06 tactical graphics as plain GeoJSON
  tagline: Axis-of-advance arrows, phase lines, mission tasks, range fans and boundaries, for OpenLayers, MapLibre or anything that reads GeoJSON.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: API reference
      link: /api/
    - theme: alt
      text: Live demo
      link: https://zaes-code.github.io/tactical-graphics/

features:
  - title: GeoJSON in, GeoJSON out
    details: Describe a graphic on a feature's properties, call one function, get the drawn symbol, its label anchors and its edit handles back. No map library, no DOM.
    link: /guide/tactical-graphic-object
  - title: Two renderers, one paint layer
    details: OpenLayers and MapLibre draw from the same symbology code, with drawing, editing and a shared createTacticalGraphics façade.
    link: /guide/rendering
  - title: FM 1-02.2 and APP-06, plate by plate
    details: The line and area graphics of FM 1-02.2 and APP-06, coded to the MIL-STD-2525 numbering, each drawable, checked against the plate that defines it, and editable wherever the symbol allows.
    link: /guide/graphics
  - title: Pictures for a picker
    details: One small SVG per graphic from the thumbnails entry point, drawn by the same paint layer as the map.
    link: /guide/rendering#a-picture-for-a-menu
---

<video class="hero-clip" autoplay muted loop playsinline poster="/images/hero-poster.jpg" aria-label="An illustrative Bastogne, December 1944 overlay drawn step by step: German axes of advance and the encirclement, the defensive line and battle positions, a howitzer range ring, target areas, an air corridor and drop zone, and the relief attack from the south, then a flight out to all 324 graphics drawn at once.">
  <source src="/images/hero.mp4" type="video/mp4">
</video>

<style>
.hero-clip { display: block; width: 100%; max-width: 1152px; margin: 0 auto; border-radius: 12px; }
/* The clip right under the hero, the feature cards after it. */
.VPHome { display: flex; flex-direction: column; }
.VPHome .VPHomeContent { order: 1; margin-top: 0; padding-bottom: 32px; }
.VPHome .VPHomeFeatures { order: 2; }
</style>
