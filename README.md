# JH Visual Cube

A lightweight 3D twisty puzzle viewer, simulator, and diagram tool inspired by VisualCube, built with React, TypeScript, Tailwind CSS, and Three.js.

## Features

- **15 Twisty Puzzles** (selectable from top dropdown, default 3×3×3):
  - **N×N×N Cubes**: `2×2`, `3×3`, `4×4`, `5×5`, `6×6`, `7×7`
  - **Cuboids & Skewb**: `2×2×3`, `3×3×2`, `Skewb`
  - **Shape Mods & Polyhedra**: `Pyraminx`, `FTO`, `Ivy Cube`, `Fisher Cube`, `Arrow 3×3`, `Megaminx`
- **3 Synchronized Views**:
  - **3D View** with numeric `X / Y / Z` angle controls & quick angle presets
  - **Top-Down View (俯視圖)**
  - **2D Net View (展開圖)**
- **Interactive Turning & Coloring**:
  - **轉動方塊 (Default)**: grouped 2×2 turn grids, whole-puzzle `x`/`y`/`z` rotations, 3D swipe-to-turn, formula execution, and scramble.
  - **旋轉視角**: orbit freely or set exact `X / Y / Z` camera angles.
  - **上色**: standard palettes, neutral grays, custom color picker, opacity control, text notation editor, and transparent PNG export (`1024px`–`4096px`).

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
```
