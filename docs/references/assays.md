# Assay reference

Values in `js/assays.js` were checked against the full Thermo Fisher guides on 30 December 2026.

| | BCA | Rapid Gold BCA | Pierce 660 nm |
|-|-|-|-|
| Wavelength | 562 nm (540 to 590 also works) | 480 nm (460 to 500 also works) | 660 nm (645 to 670 also works, with a narrower range) |
| Standard series (µg/mL) | 25, 125, 250, 500, 750, 1000, 1500, 2000 | Same as BCA | 125, 250, 500, 750, 1000, 1500, 2000 (pre-diluted set 23208) |
| Dilution-Free series (µg/mL) | 125, 250, 500, 750, 1000, 1500, 2000 (A55863) | 125, 250, 500, 1000, 2000, 5000, 10000 (A56979) | A55863; the 660 nm guide does not mention it, but the concentrations match its own set |
| Working range, microplate | 20 to 2,000 µg/mL (125 to 2,000 with 10 µL samples) | 20 to 2,000; Dilution-Free kit 20 to 10,000 | 50 to 2,000 µg/mL |
| Curve advice in the guide | "Four-parameter (quadratic) or best-fit" beats linear | "A linear curve will provide very accurate results" | "Four-parameter (quadratic)" beats linear |
| Guide | [MAN0011430](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0011430_Pierce_BCA_Protein_Asy_UG.pdf), [Dilution-Free MAN0029423](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0029423-BCAProteinWithDIlutionFreeBSA-UG.pdf) | [MAN0017135](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0017135_PierceRapidGoldBCAProteinAssayKit_UG.pdf), [Dilution-Free MAN0029413](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0029413-Pierce%20DilutionFree%20RapidGoldBCA-UG.pdf) | [MAN0016386](https://assets.thermofisher.com/TFS-Assets/LSG/manuals/MAN0016386_Pierce660nmProteinAssay_PI.pdf) |

The guides write "four-parameter (quadratic)", but these are two different curves. A quadratic has three parameters and can turn downwards; a four-parameter logistic (4PL) levels off. The app offers both under their own names.

## Blanks

**The blank is the buffer with no protein, and its concentration is 0.** It is both things at once: a buffer well, and the 0 µg/mL standard.

**Subtract the mean blank from every standard and every sample.** All five guides say so. For example, MAN0029413: "Subtract the average 480 nm absorbance measurement of the blank standard replicates from the 480 nm measurements of all other individual standard and unknown sample replicates."

**The blank is also used as a point on the curve.** The BCA and Rapid Gold dilution tables list it as "0 = Blank" alongside the other standards. The guides do not say outright whether to include it in the fit. The app does, because it anchors the low end.

Two consequences:

- Subtracting the same blank from everything does not change the concentrations, because every model here fits its own intercept. A test checks this. What matters is treating standards and samples the same way: subtract from both or from neither.
- The blank should be in the same buffer as the samples. Dilution-Free standards come in 0.9% saline. If the sample buffer itself gives colour (for example, it contains a reducing agent), a water or saline blank will not remove that, and samples will read high. For that case the app has an optional **sample buffer blank**.

### Sample buffer blank

Fill this in when the sample buffer differs from the standards' diluent. Prepare it as a sample with no protein, diluted the same way as the samples. If samples were diluted by different amounts, one buffer blank cannot match them all.

- Samples have the sample buffer blank subtracted **in place of** the standards' blank. Both already contain the reagent's own colour, so subtracting both would remove it twice.
- Standards still have only their own blank subtracted, so the curve does not change.
- It is ignored, with a warning, if there is no blank among the standards: the samples and the curve would then have different baselines.

This is the lab's choice. The Thermo Fisher guides describe a single blank.

## The protocols.io template

Checked: the spreadsheet attached to [protocols.io eq2lyorjwgx9](https://www.protocols.io/view/pierce-dilution-free-rapid-gold-bca-protein-assay-eq2lyorjwgx9/v1) (step 3.2).

Its blank handling agrees with the above: it subtracts the mean blank from all wells and includes the blank as a 0 mg/mL standard. **Do not use its concentrations, though:**

- **The final formula is wrong.** `LINEST(C15:C22, G15:G22)` fits concentration against absorbance, so concentration = slope × absorbance + intercept. The sheet calculates absorbance / slope - intercept. With the lab's Rapid Gold readings, the 10 mg/mL standard comes out as 2.5 mg/mL.
- **Its standards are for a different kit.** It lists 0.125 to 2 mg/mL; the Dilution-Free Rapid Gold kit has 0.125 to 10 mg/mL.
- **The protocol reads at 562 nm.** The kit's guide says 480 nm, or 460 to 500 nm.
