# trkr: design system

Soft neobrutalism on a Cloud Dancer canvas. Product truth lives in `PRODUCT.md` (repo root). Tokens live in `src/app/globals.css`. Primitives live in `src/components/ui/`.

## Direction and why

Pantone Cloud Dancer (11-4201, `#F0EEE9`, RGB 240 238 233, the 2026 Color of the Year) is the canvas. It is a soft lofty white, so it works as paper, not as an accent. Pantone publishes seven companion palettes for it (Powdered Pastels, Take a Break, Atmospheric, Comfort Zone, Tropic Tonalities, Light and Shadow, Glamour and Gleam) but only as images behind Pantone Connect, so no companion hexes were verifiable. The accents here follow the pastel and "Take a Break" spirit and were checked by script, not copied from swatches.

Soft neobrutalism suits a gym app:

- **Bright light.** 2px near-black borders and flat fills hold up on a phone in a bright room, where subtle greys wash out.
- **Chalky, sweaty thumbs.** Chunky pill buttons, 48px minimum targets and a pressed state that physically moves (shadow collapses) confirm a tap without looking.
- **Playful without guilt.** Colour and weight give personality, so no streaks, flames or badges are needed.
- **Soft, not loud.** Borders and hard shadows go on containers and controls. Long lists, charts and dense data stay quiet: hairline rules, no shadow on every row.

Sources: Impeccable (pbakaus/impeccable v4.6.0, used during development, not bundled) for fundamentals and the audit checklist; the user's neobrutalism brief (2px borders, `4px 4px 0` hard shadow, lemon, pink, mint, heavy grotesk, tracked small caps). The typeui.sh neobrutalism page was rate limited, so the brief itself was the spec. Emil Kowalski's `mobile-native`, `emil-design-eng` and `break-ui` skills were read from GitHub (not installed) and their rules are applied below.

## Palette

All ratios are WCAG 2.x, computed by script.

### Surfaces and ink

| Role | Light | Dark |
|---|---|---|
| canvas | `#F0EEE9` Cloud Dancer | `#151411` warm near-black |
| surface (cards, rail, tab bar) | `#FFFFFF` | `#1F1D19` |
| sunken (hover, skeleton) | `#E6E3DC` | `#0F0E0C` |
| ink, borders, shadows | `#141310` | `#F0EEE9` (Cloud Dancer) |
| muted text | `#57534B` | `#B3AEA4` |
| hairline (decorative rules) | `#CDC9BF` | `#3A3731` |
| focus ring | `#2A3FD6` | `#9DB1FF` |
| danger text | `#B42318` | `#FF9A8D` |
| danger fill | `#FF8F80` | `#FF8F80` |

| Text pair | Ratio | Why |
|---|---|---|
| ink on canvas, light | 16.02 | body and headings |
| ink on surface, light | 18.58 | text on cards |
| muted on canvas, light | 6.60 | secondary text clears AA with margin |
| muted on sunken, light | 5.97 | hover states stay readable |
| focus on canvas, light | 6.51 | focus ring needs 3:1, has double |
| danger on canvas, light | 5.67 | error text, always with words |
| ink on canvas, dark (Cloud Dancer on near-black) | 15.89 | warm, not pure white, less glare |
| muted on canvas, dark | 8.34 | |
| muted on surface, dark | 7.62 | |
| focus on canvas, dark | 8.92 | |
| danger on canvas, dark | 9.00 | |
| ink on danger fill | 8.40 | |

Dark mode is a composed palette, not an inversion: the same accents, Cloud Dancer for borders and shadows, and near-black text on every accent fill.

### Activity accents (data-viz colours)

Flat fills. Text on an accent is always `#141310` (never white). Never use an accent colour as text colour on the canvas (all are under 3:1 on Cloud Dancer); use ink on the accent fill instead.

| Kind | Hex | Ink on fill | Fill vs light canvas | Fill vs dark canvas | Icon |
|---|---|---|---|---|---|
| strength | `#FBE54D` lemon | 14.52 | 1.10 | 14.40 | Dumbbell |
| climb | `#EE76A0` pink | 6.84 | 2.34 | 6.78 | Mountain |
| run | `#FF9A3D` orange | 8.79 | 1.82 | 8.72 | Footprints |
| ride | `#6EC1F1` sky | 9.34 | 1.71 | 9.26 | Bike |
| sleep | `#9B82EE` lilac | 6.03 | 2.66 | 5.98 | Moon |
| nutrition | `#8FE3A8` mint | 12.14 | 1.32 | 12.04 | Apple |

Shape definition comes from the 2px ink border (ink vs canvas 16:1), not from the fill, which is why light fills on a light canvas still read. The primary action colour is lemon (strength shares it: the app's main verb is training, and every strength element also carries the dumbbell and the word).

**Colour-blind check** (Machado simulation, minimum pairwise OKLab distance x100; 10 or more is clearly separable, normal vision is 14.75):

| Vision | Min distance | Closest pair |
|---|---|---|
| protanopia | 10.97 | strength/nutrition |
| deuteranopia | 11.27 | run/nutrition |
| tritanopia (rare) | 4.67 | climb/run |

Lightness is spread on purpose (relative luminance: sleep 0.29, climb 0.34, run 0.45, ride 0.48, nutrition 0.64, strength 0.77). Rule: **colour is never the only code.** Every coloured element carries its icon and a text label. Charts add a direct label or a pattern (stripes for ride, dots for sleep) when two series sit side by side.

## Typography

- **Display and numerals: Bricolage Grotesque** (`--font-bricolage`, variable, weights 700 to 800). Heavy, slightly quirky grotesk with ink-trap character. Used for titles, buttons, stat numbers.
- **Body and UI: Hanken Grotesk** (`--font-hanken`). Neutral, legible at 16px, good tabular figures. Not on Impeccable's overused list.
- Both load through `next/font/google` with `display: swap`.
- Numerals: `tabular-nums` on stats, meters and any column of numbers.

Fixed rem scale (ratio about 1.2, no fluid sizes in product UI):

| Token | Size | Use |
|---|---|---|
| `text-label` | 12px | small uppercase tracked labels (`.label-caps`), 0.08em, bold |
| `text-sm` | 14px | secondary text, hints, deltas |
| `text-base` | 16px | body, inputs (never smaller: stops iOS zoom) |
| `text-lg` | 19px | button text (large), lead lines |
| `text-xl` | 23px | empty-state and card titles |
| `text-2xl` | 28px | sheet titles |
| `text-3xl` | 36px | page titles, normal stats |
| `text-stat` | 52px | hero numbers |

Body measure 65 to 75ch for prose. Headings balance (`text-wrap: balance`). No label sits above a page title.

## Spacing, radii, depth

- Spacing: Tailwind 4px base. Prefer 4, 8, 12, 16, 20, 24, 32, 48. Tight inside a group (8 to 12), generous between groups (24 to 32).
- Radii: `rounded-sm` 8, `rounded-md` 14 (inputs), `rounded-card` 20, `rounded-pill` for buttons, chips, tabs.
- Border: 2px solid `--line` on every container and control. Hairline 1px rules only inside dense lists.
- Shadow: hard offset, no blur. `shadow-nb-sm` 2px, `shadow-nb` 4px, `shadow-nb-lg` 6px. Pressed: translate by the shadow offset and set shadow to zero (`.nb-press`).
- Touch targets: 48px default (`min-h-12`), 56px for the main action, 40px floor for secondary small buttons, 44px for toggle chips.

## Motion

- Easing: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`; drawers use `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`. Never ease-in.
- Press feedback 120ms on pointer-down (`:active`), never on release. Colour hover 150ms.
- Sheet 320ms slide (bottom sheet on phones, fade and rise on desktop). Meter fill 500ms.
- No page-load choreography. Motion explains state only. Under `prefers-reduced-motion` the skeleton stops pulsing and transitions drop to 1ms; state still changes.

## Mobile-native rules (from Emil Kowalski's mobile-native)

`viewport-fit=cover` with `env(safe-area-inset-*)` on the tab bar, top bar and sheet. `100dvh` for the shell. `-webkit-tap-highlight-color: transparent` plus an `:active` state on everything tappable. `touch-action: manipulation` and `user-select: none` on controls only (never on body). Hover rules only through Tailwind's `hover:` (compiled behind `(hover: hover)`). Inputs 16px. `overscroll-behavior: none` on `html`, `contain` in sheets. One `theme-color` per colour scheme. Test on a real phone: emulation hides sticky hover, tap delay and safe areas.

## Components (src/components/ui)

Button (primary lemon, secondary white, danger, ghost; sizes md, lg, sm, icon; `href` renders a link; `loading`), Card (`accent`, `interactive`, never nested), Input and Textarea (persistent label, `hint`, `error`), Stat (`label`, `value`, `unit`, `delta`, `deltaDirection`, `kind`, `size`), Meter or ProgressBar (`value`, `max`, `label`, `display`, `kind`), Chip (`kind`, `selected`, `onClick` makes it a toggle), SegmentedControl, Sheet or Dialog (native dialog, bottom sheet on phones), EmptyState, PageHeader, Skeleton. Activity map and helpers in `activity.tsx` (`ACTIVITY`, `toActivityKind`).

## Rules for every screen

1. **No streaks, flames, badges, "don't break the chain", confetti, or consecutive-day counts.** Show weekly totals against goals, and trends. Deltas are neutral: an arrow and words, no green or red judgement.
2. **No nested cards.** One Card level. Inside it use spacing, hairline rules, Chips.
3. **Soft means quiet data.** Lists of rows use hairline dividers, not a bordered shadowed card per row. Charts use thin rules and flat accent fills with a 2px ink stroke on bars, no shadows.
4. **Text on accents is near-black.** Accent colours are fills only, never text colour.
5. **Icon plus label on every coloured element.** Colour is never the only cue.
6. **One thumb.** Primary actions at the bottom half, 48px or larger, prefilled values from last time, numeric inputs with `inputmode="decimal"`.
7. **Copy is short and calm.** Controls name their action ("Save workout"). Errors say what failed and how to recover. Empty states say what goes here and how it fills. No exclamation marks, no scolding.
8. **Guidance at the point of action:** one muted line saying why this exercise, serving or supplement.
9. **Page title first.** No eyebrow label above an `h1`. Small caps labels are for stats and form fields.
10. **No em-dashes** in copy, code comments or docs.
11. Use `callTool` from `src/lib/api-client.ts` for data. Wrap lists in Skeletons while loading, EmptyState when empty.
12. Sheets and dialogs only for tasks that need focus (edit a set, confirm a delete). Prefer inline.

## Anti-pattern notes

Impeccable bans hard offset shadows, big-number stat tiles and bordered cards unless the world is actually neobrutalist. This is, by the user's brief, so they are used deliberately and sparingly: the hero Stat is used once per screen, not as a grid of identical tiles. Gradient text, glass blur, colored side borders, emoji as icons and nested cards remain banned.
