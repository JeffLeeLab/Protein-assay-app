// Assay definitions. Values were checked against the Thermo Fisher guides
// linked in `docs` (see docs/references/assays.md). Adding an assay means
// adding an entry here.

const GUIDES = "https://assets.thermofisher.com/TFS-Assets/LSG/manuals/";

const DILUTED_2MG = [2000, 1500, 1000, 750, 500, 250, 125, 25];
const PREDILUTED_2MG = [2000, 1500, 1000, 750, 500, 250, 125];
const DILUTION_FREE_10MG = [10000, 5000, 2000, 1000, 500, 250, 125];

export const ASSAYS = [
  {
    id: "bca",
    tab: "BCA",
    name: "Pierce BCA Protein Assay",
    wavelength: 562,
    defaultModel: "quadratic",
    fitNote:
      "The guide says a \"four-parameter (quadratic)\" or best-fit curve is more accurate than a straight line.",
    series: [
      {
        id: "standard",
        label: "Standard range",
        detail: "25 to 2,000 µg/mL, diluted from the 2 mg/mL BSA stock",
        concentrations: DILUTED_2MG,
      },
      {
        id: "dilution-free",
        label: "Dilution-Free",
        detail: "125 to 2,000 µg/mL tube strip (A55863)",
        concentrations: PREDILUTED_2MG,
      },
    ],
    docs: [
      { label: "BCA kit user guide", url: GUIDES + "MAN0011430_Pierce_BCA_Protein_Asy_UG.pdf" },
      {
        label: "BCA with Dilution-Free standards",
        url: GUIDES + "MAN0029423-BCAProteinWithDIlutionFreeBSA-UG.pdf",
      },
    ],
  },
  {
    id: "rapid-gold",
    tab: "Rapid Gold BCA",
    name: "Pierce Rapid Gold BCA Protein Assay",
    wavelength: 480,
    defaultModel: "linear",
    defaultSeries: "dilution-free", // otherwise the first series
    fitNote:
      "The guide recommends a straight line. It can misread the lowest standards, so check the % of true column.",
    series: [
      {
        id: "standard",
        label: "Standard range",
        detail: "25 to 2,000 µg/mL, diluted from the 2 mg/mL BSA stock",
        concentrations: DILUTED_2MG,
      },
      {
        id: "dilution-free",
        label: "Dilution-Free",
        detail: "125 to 10,000 µg/mL tube strip (A56979)",
        concentrations: DILUTION_FREE_10MG,
      },
    ],
    docs: [
      {
        label: "Rapid Gold BCA user guide",
        url: GUIDES + "MAN0017135_PierceRapidGoldBCAProteinAssayKit_UG.pdf",
      },
      {
        label: "Dilution-Free Rapid Gold user guide",
        url: GUIDES + "MAN0029413-Pierce%20DilutionFree%20RapidGoldBCA-UG.pdf",
      },
    ],
  },
  {
    id: "pierce-660",
    tab: "Pierce 660",
    name: "Pierce 660 nm Protein Assay",
    wavelength: 660,
    defaultModel: "4pl",
    fitNote:
      "The guide says a \"four-parameter (quadratic)\" curve is more accurate than a straight line.",
    series: [
      {
        id: "standard",
        label: "Standard range",
        detail: "125 to 2,000 µg/mL pre-diluted BSA set (23208, supplied with kit 22662)",
        concentrations: PREDILUTED_2MG,
      },
      {
        id: "dilution-free",
        label: "Dilution-Free",
        detail: "125 to 2,000 µg/mL tube strip (A55863)",
        concentrations: PREDILUTED_2MG,
      },
    ],
    docs: [
      {
        label: "Pierce 660 nm instructions",
        url: GUIDES + "MAN0016386_Pierce660nmProteinAssay_PI.pdf",
      },
    ],
  },
];

export const assayById = (id) => ASSAYS.find((a) => a.id === id);
