# Protein Assay Calculator

Works out sample concentrations from plate-reader absorbances for three Thermo Fisher protein assays: **BCA**, **Rapid Gold BCA** and **Pierce 660 nm**. It runs entirely in your browser, and your readings are never sent anywhere.

## Using it

1. Pick the assay at the top, then the standard series and number of replicates on the left.
2. Type or paste raw absorbances for the standards. The 0 µg/mL row is the blank, which is subtracted for you.
3. Type or paste the samples. Unnamed samples are called Sample 1, Sample 2 and so on.
   If your sample buffer differs from the standards' diluent, also fill in the sample buffer blank.
4. Check the curve. R² alone can hide a poor low end, so also look at **% of true**: how closely each standard reads back.
5. Download the results as Excel (with the plot), CSV, or a PDF of the plot. Gel loading volumes are at the bottom of the page.

"Load example" on the Rapid Gold BCA and Pierce 660 tabs shows a real plate.

How blanks are handled, and where the standard values come from: [docs/references/assays.md](docs/references/assays.md).

## Running it locally

```bash
npm start
```

Then open http://localhost:8000. There is nothing to install or build, but opening `index.html` directly from disk will not work.

## Tests

```bash
npm test
```

The browser tests also need Playwright:

```bash
npm install --no-save playwright && npx playwright install chromium
```

```bash
npm run test:browser
```

## Publishing

Every push to `main` is tested, then published to GitHub Pages. This needs **Settings > Pages > Source** set to **GitHub Actions** once.

## Third-party files

[ExcelJS](https://github.com/exceljs/exceljs) and [jsPDF](https://github.com/parallax/jsPDF) (MIT) are in `vendor/`. [DM Sans](https://github.com/googlefonts/dm-fonts) (SIL Open Font License) is in `fonts/`.
