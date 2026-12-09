---
name: Plan A
description: A measured architectural schedule for complex days, with flights treated as information-dense travel documents.
colors:
  limestone-ground: "#eae9e8"
  limestone-surface: "#f4f2ef"
  graphite-ink: "#0b0b0b"
  zinc-muted: "#5c5c59"
  zinc-line: "#aaa9a4"
  zinc-edge: "#8f8f8a"
  zinc-ring: "#696a66"
  aged-brass: "#887748"
  brass-tint: "#ded9cb"
  on-brass: "#ffffff"
  limestone-wash: "#e2e0dc"
  oxide-error: "#9a3f32"
  night-ground: "#151614"
  night-surface: "#1c1d1a"
  chalk-ink: "#eceae4"
  night-muted: "#aaa9a2"
  night-line: "#454640"
  night-edge: "#64645d"
  night-ring: "#8b8b83"
  night-brass: "#b39b60"
  night-brass-label: "#c1a76a"
  night-tint: "#2d2b23"
  on-night-brass: "#11120f"
  night-wash: "#20211e"
  night-error: "#ef8a7b"
typography:
  display:
    fontFamily: "Finlandica, Arial Narrow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "42px"
    fontWeight: 700
    lineHeight: 0.98
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Finlandica, Arial Narrow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Finlandica, Arial Narrow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Lato, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0.005em"
  label:
    fontFamily: "Lato, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.2em"
rounded:
  none: "0px"
  check: "2px"
  icon: "3px"
  control: "4px"
  container: "6px"
  sheet-desktop: "8px"
  sheet-mobile-top: "12px"
spacing:
  hairline: "1px"
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "24px"
  section: "32px"
components:
  button-primary:
    backgroundColor: "{colors.aged-brass}"
    textColor: "{colors.on-brass}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.limestone-surface}"
    textColor: "{colors.graphite-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  field:
    backgroundColor: "{colors.limestone-surface}"
    textColor: "{colors.graphite-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "48px"
  check:
    backgroundColor: "{colors.aged-brass}"
    textColor: "{colors.on-brass}"
    rounded: "{rounded.check}"
    size: "24px"
  mode-active:
    backgroundColor: "{colors.aged-brass}"
    textColor: "{colors.on-brass}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    height: "48px"
---

# Design System: Plan A

<!-- impeccable:design-map -->
Name: Plan A
Colors: primary: aged-brass #887748; secondary: oxide-error #9a3f32; neutral: limestone-ground #eae9e8; primary: brass-tint #ded9cb; primary: night-brass #b39b60; primary: night-brass-label #c1a76a (+19 more in the sidecar)
Fonts: Finlandica (display, headline, title); Lato (body, label)
Spacing: hairline 1px, xs 4px, sm 8px, md 12px, lg 16px, xl 20px, xxl 24px, section 32px
Radius: none 0px, check 2px, icon 3px, control 4px, container 6px, sheet-desktop 8px, sheet-mobile-top 12px
North Star: "The Architect's Schedule"
Rules:
- The Scarce Brass Rule. Brass communicates action, selection, completion, or flight indexing.
- The Semantic Parity Rule. Dark mode changes values, never roles: every light token has the same purpose and hierarchy at night.
- The Accent-Is-Index Rule. Artifact colour identifies an entry; it never changes the application theme or carries status by itself.
- The Two-Face Rule. Finlandica names and summarizes; Lato explains and operates.
- The Continuous Grid Rule. Every row and artifact aligns to the existing time rail and rules; category treatment may change internal structure, never the timeline geometry.
- The Rules-Before-Shadows Rule. If a border, tonal change, or spacing break can express the hierarchy, use it.
- The Rectilinear Default Rule. Every new control or container starts at 0–4px and may reach 6px only when its scale needs it.
- (+1 more)
Don't:
- Don't turn None entries, gaps, or form groups into soft lifestyle cards.
- Don't use pill geometry for containers or controls; Tailwind radius aliases must continue to resolve to the architectural 4–6px scale.
- Don't mix artifact cues: boarding-pass perforations and airport codes remain flight-only, while every other category keeps its own restrained structure.
- Don't invent live flight facts such as gates, terminals, delays, or status.
- Don't add shadows to resting content or introduce decorative gradients, photography, or illustration.
- Don't let a desktop viewport turn the plan into a multi-panel dashboard; one mode remains the one job on screen.
- Don't force routine work into travel artifacts or imply that every week needs a location.
Full: .impeccable/design-full.md (read a section when you need its detail)
