`AGENTS.md` is the file to edit; `CLAUDE.md` is a symlink to it.

## Project overview

A protein assay calculator that runs entirely in the browser and is hosted on GitHub Pages. The user enters absorbance readings for standards and samples; the app fits a standard curve and reports sample concentrations.

**Status: planned, not built.** No app code yet.

## Requirements

- Static hosting on GitHub Pages: no server, and readings never leave the browser.
- One tab per assay along the top, starting with BCA, Rapid Gold BCA and Pierce 660 nm. Each tab links to the manufacturer's documentation.
- One, two or three replicates for standards and for samples.
- A choice of standard series: the standard range or Thermo Fisher Dilution-Free standards.
- Standard curve plot with the fit and R².
- Results table of sample concentrations. Names are editable and default to Sample 1, Sample 2, Sample 3, and so on.
- Export as `.xlsx` with the plot embedded, or as CSV plus a PDF of the plot.
- Layout and design follow the lab's smFISH app: https://github.com/JeffLeeLab/smFISHProbeDesign (`streamlit_app/`, theme in `streamlit_app/.streamlit/config.toml`). Do not copy its Styrene B font files: they are trial versions.

## Assay reference

Taken from search extracts of Thermo Fisher pages, not from the full manuals. **Check every value against the linked PDF before putting it in code.**

| Assay | Wavelength | Dilution-Free standards (µg/mL) | Guide |
|-|-|-|-|
| BCA | 562 nm | 125, 250, 500, 750, 1000, 1500, 2000 | [MAN0011430](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0011430_Pierce_BCA_Protein_Asy_UG.pdf), [Dilution-Free MAN0029423](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0029423-BCAProteinWithDIlutionFreeBSA-UG.pdf) |
| Rapid Gold BCA | 480 nm | 125, 250, 500, 1000, 2000, 5000, 10000 | [MAN0017135](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0017135_PierceRapidGoldBCAProteinAssayKit_UG.pdf), [Dilution-Free MAN0029413](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0029413-Pierce%20DilutionFree%20RapidGoldBCA-UG.pdf) |
| Pierce 660 nm | 660 nm | To confirm | MAN0016386 (public link to confirm) |

## Calculation pitfalls

- **R² does not show whether the low end of the curve is right.** Report the back-calculated concentration of each standard next to R².
- **A quadratic can peak below the highest reading.** Above the peak there is no valid concentration: report none, and never clamp to the peak.
- **Blank replicate cells are missing values, not zeros.** Samples with no readings get no result.

## Decisions

Static HTML and JavaScript with no build step. The agreed design, calculation rules and build order are in [docs/plans/v1.md](docs/plans/v1.md); read it before writing code, and update it when a decision changes.
