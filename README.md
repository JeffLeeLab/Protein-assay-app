# Protein Assay Calculator

Works out sample concentrations from plate-reader absorbances for three Thermo Fisher protein assays: **BCA**, **Rapid Gold BCA** and **Pierce 660 nm**. It runs entirely in your browser. Your readings are not sent anywhere, unless you choose to use [Fill from image](#fill-from-image).

## Using it

1. Pick the assay at the top, then the standard series and number of replicates on the left.
2. Type or paste raw absorbances for the standards. The 0 µg/mL row is the blank, which is subtracted for you.
3. Type or paste the samples. Unnamed samples are called Sample 1, Sample 2 and so on.
   If your sample buffer differs from the standards' diluent, also fill in the sample buffer blank.
4. Check the curve. R² alone can hide a poor low end, so also look at **% of true**: how closely each standard reads back.
5. Download the results as Excel (with the plot), CSV, or a PDF of the plot. Gel loading volumes are at the bottom of the page.

"Load example" on the Rapid Gold BCA and Pierce 660 tabs shows a real plate.

How blanks are handled, and where the standard values come from: [docs/references/assays.md](docs/references/assays.md).

## Fill from image

Reads plate-reader screenshots and photos of handwritten notes into the tables, using [DeepSeek](https://api-docs.deepseek.com/guides/vision/). Add up to six images in any order, such as the plate-reader output and your 96-well layout: DeepSeek works out what each one shows and matches them by well or sample name. You can also add instructions, such as which columns are standards. Nothing is filled in until you have compared the values with the images and accepted them. Misread digits can look normal, so check every value. If your plate reader can export text or Excel, pasting is safer.

**Setting up a lab.** One person creates a key at [platform.deepseek.com](https://platform.deepseek.com/api_keys), selects **Fill from image** and saves it, then selects **Key and lab link > Copy setup link**. Everyone else opens that link once per browser.

- Anyone with the link can spend the credit on that DeepSeek account. Share it privately and keep the balance small. To cancel it, delete the key at DeepSeek.
- Never put the key or the link in this repository.
- The images and instructions go to DeepSeek, a company in China. Check your institution's rules, and do not send patient details or anything confidential.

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
