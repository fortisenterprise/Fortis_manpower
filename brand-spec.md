# Fortis Manpower Brand Spec (Elite Upgrade)

## Visual System
- **Core Aesthetic:** Glassmorphism 2.0 with Liquid Glows.
- **Background:** Deep obsidian with moving liquid gradients.
- **Typography:** 
  - Display: 'Playfair Display' (Serif, 0px letter-spacing)
  - Body: 'Inter' (Sans, -0.01em tracking)
  - Metadata: 'Inter' (Semi-bold, 1px letter-spacing, uppercase)

## Color Tokens (OKLch)
- `--bg`: `oklch(10% 0.01 240)` (Deep Obsidian)
- `--surface`: `oklch(15% 0.02 240 / 0.4)` (Glass Glass)
- `--fg`: `oklch(98% 0.005 240)` (Off-white)
- `--muted`: `oklch(60% 0.01 240)` (Subtle Grey)
- `--border`: `oklch(100% 0 0 / 0.1)` (Fine hairline)
- `--accent`: `oklch(70% 0.15 200)` (Electric Cyan for glows)
- `--glow-1`: `oklch(60% 0.2 280 / 0.15)` (Deep Purple Glow)
- `--glow-2`: `oklch(70% 0.2 200 / 0.15)` (Cyan Glow)

## Layout Posture
- **Radii:** 16px for cards, 100px for buttons.
- **Borders:** 1px solid with 10% opacity white.
- **Shadows:** None (let glows and blurs define depth).
- **Transitions:** `0.8s cubic-bezier(0.16, 1, 0.3, 1)`

## New Elements
1. **Liquid BG:** SVG `feTurbulence` + `feDisplacementMap` for "moving liquid" effect.
2. **Talent Map:** SVG-based India map with pulsating hotspots.
3. **Step Flow:** Multi-step wizard (1. Position, 2. Personal, 3. Upload).
4. **Carousel:** CSS-only or light JS glassmorphic cards.
