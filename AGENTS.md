`AGENTS.md` is the file to edit; `CLAUDE.md` is a symlink to it.

## Project overview

A protein assay calculator (BCA, Rapid Gold BCA, Pierce 660 nm) that runs entirely in the browser and is hosted on GitHub Pages. Plain HTML, CSS and JavaScript modules: no framework, no build step, no server.

- Agreed design and calculation rules: [docs/plans/v1.md](docs/plans/v1.md). Update it when a decision changes.
- Assay values, blank handling and sources: [docs/references/assays.md](docs/references/assays.md).
- Look and layout follow the lab's smFISH app (https://github.com/JeffLeeLab/smFISHProbeDesign). Do not copy its Styrene B font files: they are trial versions.

## Commands

```bash
npm start              # serve on http://localhost:8000
npm test               # calculation tests, no dependencies
npm run test:browser   # Playwright tests of the page and downloads (DeepSeek is faked)
python tests/reference/make_reference.py   # regenerate SciPy reference fits (numpy, scipy)
```

## Layout

| File | Purpose |
|-|-|
| `js/assays.js` | Assay definitions: wavelength, standard series, default fit, guide links |
| `js/fit.js` | Linear, quadratic and 4PL fits, inversion, fallback to a simpler model |
| `js/analysis.js` | Blank subtraction, concentrations, range flags, warnings, equation text |
| `js/gel.js` | Gel loading volumes |
| `js/paste.js` | Parsing typed and pasted cells |
| `js/state.js` | Typed text per assay, saved in `localStorage` |
| `js/chart.js` | Plot as a list of shapes, drawn as SVG or into a PDF |
| `js/export.js` | Excel, CSV and PDF downloads |
| `js/app.js` | Page layout and events |
| `js/ai.js` | Fill from image: DeepSeek request, checking the reply, filling the tables |
| `js/ai-panel.js` | Fill from image window: crop, instructions, checking the values |
| `js/ai-key.js` | DeepSeek key and lab setup link |
| `js/dom.js` | `h()`, the helper that builds page elements |
| `js/examples.js` | Lab data for "Load example" and the tests |
| `vendor/` | ExcelJS and jsPDF, loaded only on download |

`fit.js`, `analysis.js`, `gel.js`, `paste.js`, `assays.js`, `ai.js` and `examples.js` do not touch the page, so they can be tested in Node.

## Rules

- **R² does not show whether the low end of the curve is right.** Keep the read-back of each standard visible next to it.
- **Never clamp to the peak of a quadratic.** Above the peak there is no valid concentration, so report none.
- **Empty and excluded readings are missing, not zero.**
- **Never fall back to another model silently.** The screen and every export must name the fit actually used.
- **Sample names are untrusted text.** Use `textContent` or the escaping in `chart.js`, never `innerHTML`.
- **Readings must not leave the browser**, except an image the user chooses to send with Fill from image. The page's Content-Security-Policy allows `api.deepseek.com` only; add no other host.
- **Values read from an image are never used until the user accepts them** beside the image.
- **Never commit a DeepSeek key or a setup link** (`#key=...`). The repository and site are public. Keep keys out of exports, saved readings and error messages.
- Any change to `fit.js` must still match SciPy and both lab workbooks (`npm test`).
- Bump `APP_VERSION` in `js/version.js` and `version` in `package.json` together. Exports carry the version.

## Adding an assay

Add an entry to `ASSAYS` in `js/assays.js`, and optionally real data to `js/examples.js`. The tab, sidebar and exports follow from it. Check the values against the manufacturer's guide and record them in `docs/references/assays.md`.
