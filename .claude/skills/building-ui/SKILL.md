---
name: building-ui
description: How to build UI. Use before adding or changing a screen, a feature, or a component.
---

# Building UI

1. Build a new feature in the prototype first.
2. Use the existing components. When none fits, add a new shared one and show it in the gallery.
3. Take the look from the theme: colors, fonts, text sizes, letter case, corners, shadows, line widths, chart styles, and the paddings of buttons, fields, panels, tables and tabs.
4. Set only the layout in a component: order, columns, widths, and gaps between blocks.
5. When no theme value fits, add one to its section in `frontend/src/styles/themeContract.ts` and to every theme.
6. Never name a theme in a component.
