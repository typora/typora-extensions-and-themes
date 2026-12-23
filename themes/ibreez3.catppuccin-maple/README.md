# Catppuccin Maple (Typora 2.0)

All four official [Catppuccin](https://github.com/catppuccin/catppuccin) flavors (**Latte**, **Frappé**, **Macchiato**, **Mocha**) rebuilt natively for **Typora 2.0** (`theme.toml` + `theme.css`), tuned for [Maple Mono](https://github.com/subframe7536/maple-font).

## Included Themes

| Theme | Scheme | Base | Mantle | Text | Syntax (Built-in Shiki) |
| --- | :---: | :---: | :---: | :---: | --- |
| **Catppuccin Latte** | Light | `#eff1f5` | `#e6e9ef` | `#4c4f69` | `catppuccin-latte` |
| **Catppuccin Frappé** | Dark | `#303446` | `#292c3c` | `#c6d0f5` | `catppuccin-frappe` |
| **Catppuccin Macchiato** | Dark | `#24273a` | `#1e2030` | `#cad3f5` | `catppuccin-macchiato` |
| **Catppuccin Mocha** | Dark | `#1e1e2e` | `#181825` | `#cdd6f4` | `catppuccin-mocha` |

## Features

- Native **Typora 2.0** `theme.toml` configuration (editor, HTML/PDF/image export, and Word styles).
- Built-in **Shiki Catppuccin** syntax highlighting matching each flavor.
- **Accent swatches** right inside `Settings ▸ View`: Mauve (default), Blue, Lavender, Pink, Teal, Sapphire, Peach, Green, and Red.
- **Maple Mono** contextual ligatures (`calt` / `liga`) and cursive italics, with cross-platform CJK/monospace fallbacks (fonts are not bundled to keep the package lightweight).
- Styled rainbow headings (`h1`–`h6`), GitHub alerts, blockquotes, TOC, tables, `<kbd>`, task lists, and full window `[chrome]`.

## Recommended Font

Install **`Maple Mono NF CN`** for the intended typography (graceful system fallbacks are used if absent):

- **macOS (Homebrew):** `brew install --cask font-maple-mono-nf-cn`
- **Windows (Scoop):** `scoop bucket add nerd-fonts && scoop install Maple-Mono-NF-CN`
- **Manual:** [subframe7536/maple-font Releases](https://github.com/subframe7536/maple-font/releases)

## Credits & License

- Theme package: [MIT](./LICENSE)
- Palette: [Catppuccin](https://github.com/catppuccin/catppuccin) (MIT)
- Recommended font: [Maple Mono](https://github.com/subframe7536/maple-font) (OFL-1.1)
