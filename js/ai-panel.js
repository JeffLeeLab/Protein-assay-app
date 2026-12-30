// "Fill from image" window: choose and crop an image, read it, check the values.

import { applyProposal, buildRequest, doubt, readImage, replicates } from "./ai.js";
import { getKey, looksLikeKey, setKey, setupLink } from "./ai-key.js";
import { h } from "./dom.js";
import { parseNumber } from "./paste.js";

// DeepSeek shrinks images to about this many pixels, so sending more gains nothing.
const SEND_PIXELS = 1300 * 1300;
const MAX_SIDE = 4096; // phones limit canvas size

/**
 * @param {{assay, state, onAccept: (newState, summary: string) => void}} o
 */
export function openImagePanel({ assay, state, onAccept }) {
  let image = null; // canvas holding the full image
  let crop = null; // { x, y, w, h } as fractions, or null
  let instruction = "";
  let change = "";
  let proposal = null;
  let sent = null; // the exact image DeepSeek saw
  let error = null;
  let busy = null; // AbortController while waiting
  let editKey = false;

  const dialog = h("dialog", {
    className: "ai",
    "aria-labelledby": "ai-title",
    onclose: () => {
      busy?.abort();
      dialog.remove();
    },
    onpaste: (e) => {
      const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
      if (!file || !getKey() || busy) return;
      e.preventDefault();
      choose(file);
    },
    ondragover: (e) => e.preventDefault(),
    ondrop: (e) => {
      e.preventDefault();
      const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
      if (file && getKey() && !busy) choose(file);
    },
  });
  document.body.append(dialog);
  render();
  dialog.showModal();

  function render() {
    const body = !getKey() || editKey ? keyView() : proposal ? reviewView() : imageView();
    dialog.replaceChildren(
      h("div", { className: "ai-head" },
        h("h2", { id: "ai-title" }, `Fill ${assay.tab} from an image`),
        h("button", { className: "btn", onclick: () => dialog.close() }, "Close")),
      ...(error ? [h("p", { className: "note", role: "alert" }, error)] : []),
      ...body,
    );
  }

  // ---- Key ----

  function keyView() {
    const saved = getKey();
    const input = h("input", {
      id: "ai-key", className: "field", type: "password", autocomplete: "off", spellcheck: false, placeholder: "sk-...",
    });
    const save = () => {
      const key = input.value.trim();
      if (!looksLikeKey(key)) {
        error = "That does not look like a DeepSeek key. It should start with sk-.";
      } else {
        setKey(key);
        error = null;
        editKey = false;
      }
      render();
    };
    const link = h("input", { className: "field", readOnly: true, hidden: true, "aria-label": "Lab setup link" });
    const copied = h("p", { className: "muted small", role: "status" });
    return [
      !saved && h("p", {}, "This uses DeepSeek to read a screenshot or a photo of your notes. It needs a key, once per browser."),
      !saved && h("p", {}, "If your lab has a setup link, close this and open the link instead. Otherwise, paste a key from ",
        h("a", { href: "https://platform.deepseek.com/api_keys", target: "_blank", rel: "noopener noreferrer" }, "platform.deepseek.com"), "."),
      h("div", {},
        h("label", { className: "label", htmlFor: "ai-key" }, saved ? "Replace the saved key" : "DeepSeek key"),
        h("div", { className: "row nowrap" }, input, h("button", { className: "btn primary", onclick: save }, "Save key"))),
      saved && h("div", { className: "stack" },
        h("strong", {}, "Set up the rest of the lab"),
        h("p", { className: "muted small" },
          "Opening this link once sets up a browser. Anyone who has it can spend the credit on this DeepSeek account, so share it privately and keep the balance small. To cancel it, delete the key at DeepSeek."),
        h("div", { className: "row nowrap" }, link,
          h("button", {
            className: "btn",
            onclick: async () => {
              link.value = setupLink(getKey());
              link.hidden = false;
              link.select();
              try {
                await navigator.clipboard.writeText(link.value);
                copied.textContent = "Copied.";
              } catch {
                copied.textContent = "Copy the link from the box.";
              }
            },
          }, "Copy setup link")),
        copied),
      saved && h("div", { className: "row" },
        h("button", {
          className: "btn",
          onclick: () => {
            editKey = false;
            error = null;
            render();
          },
        }, "Back"),
        h("button", {
          className: "btn",
          onclick: () => {
            setKey(null);
            editKey = false;
            render();
          },
        }, "Remove key from this browser")),
      privacy(),
    ].filter(Boolean);
  }

  function privacy() {
    return h("p", { className: "muted small" },
      "The image and your instructions are sent to DeepSeek, a company in China. Do not include patient details or anything confidential.");
  }

  // ---- Choose and crop ----

  function imageView() {
    const file = h("input", {
      type: "file", accept: "image/*", id: "ai-file", className: "visually-hidden",
      onchange: () => file.files[0] && choose(file.files[0]),
    });
    const pick = h("label", { className: `btn as-button${image ? "" : " primary"}`, htmlFor: "ai-file" }, image ? "Choose another" : "Choose or take a photo");
    return [
      h("div", { className: "row" }, file, pick,
        image && h("button", { className: "btn", disabled: !!busy, onclick: rotate }, "Rotate"),
        image && crop && h("button", { className: "btn", disabled: !!busy, onclick: () => { crop = null; render(); } }, "Remove crop"),
        h("button", { className: "btn", disabled: !!busy, onclick: () => { editKey = true; error = null; render(); } }, "Key and lab link")),
      image
        ? h("p", { className: "muted small" }, "Drag across the image to crop it to the readings. Small, tightly cropped images are read more accurately.")
        : h("p", { className: "muted small" }, "You can also paste a screenshot here (Ctrl+V or Cmd+V), or drop a file."),
      image && cropper(),
      h("div", {},
        h("label", { className: "label", htmlFor: "ai-instruction" }, "Instructions (optional)"),
        h("textarea", {
          id: "ai-instruction", className: "field", rows: 3, value: instruction, disabled: !!busy,
          placeholder: "For example: columns 1 and 2 are standards in duplicate, highest at the top, blank in row H. Samples start in column 3. S3 was diluted 1 in 5.",
          oninput: (e) => (instruction = e.target.value),
        })),
      actions("Read image", () => ask(), !image),
      privacy(),
    ].filter(Boolean);
  }

  function actions(label, run, disabled) {
    if (!busy) return h("div", { className: "row" }, h("button", { className: "btn primary", disabled, onclick: run }, label));
    const seconds = h("span", {}, "0");
    const start = Date.now();
    const timer = setInterval(() => {
      if (!seconds.isConnected && Date.now() - start > 1000) return clearInterval(timer);
      seconds.textContent = Math.round((Date.now() - start) / 1000);
    }, 1000);
    return h("div", { className: "row", role: "status" }, h("span", {}, "Reading the image. This can take a minute. ", seconds, " s"),
      h("button", { className: "btn", onclick: () => busy?.abort() }, "Cancel"));
  }

  async function choose(file) {
    error = null;
    try {
      const bitmap = await createImageBitmap(file);
      const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      image = draw(bitmap, 0, 0, bitmap.width, bitmap.height, k);
      bitmap.close();
      crop = null;
      proposal = null;
    } catch {
      error = "That file could not be opened as an image. Try a PNG or JPEG.";
    }
    render();
  }

  function draw(source, x, y, w, hgt, k) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(hgt * k));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#fff"; // transparent screenshots would turn black in a JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, x, y, w, hgt, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function rotate() {
    const turned = document.createElement("canvas");
    turned.width = image.height;
    turned.height = image.width;
    const ctx = turned.getContext("2d");
    ctx.translate(turned.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(image, 0, 0);
    image = turned;
    crop = null;
    render();
  }

  function cropper() {
    const box = h("div", { className: "crop-box", hidden: !crop });
    const place = () => {
      box.hidden = !crop;
      if (!crop) return;
      for (const [side, v] of [["left", crop.x], ["top", crop.y], ["width", crop.w], ["height", crop.h]]) box.style[side] = `${v * 100}%`;
    };
    const area = h("div", { className: "cropper" }, image, box);
    place();
    let from = null;
    const at = (e) => {
      const r = image.getBoundingClientRect();
      const limit = (v) => Math.min(1, Math.max(0, v));
      return [limit((e.clientX - r.left) / r.width), limit((e.clientY - r.top) / r.height)];
    };
    area.addEventListener("pointerdown", (e) => {
      if (busy) return;
      e.preventDefault();
      from = at(e);
      area.setPointerCapture(e.pointerId);
    });
    area.addEventListener("pointermove", (e) => {
      if (!from) return;
      const [x, y] = at(e);
      crop = { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]) };
      place();
    });
    area.addEventListener("pointerup", () => {
      from = null;
      if (crop && (crop.w < 0.03 || crop.h < 0.03)) crop = null; // a click, not a drag
      render();
    });
    return area;
  }

  // ---- Ask DeepSeek ----

  async function ask(changeText) {
    error = null;
    if (!changeText) {
      const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
      const [w, hgt] = [c.w * image.width, c.h * image.height];
      const k = Math.min(1, Math.sqrt(SEND_PIXELS / (w * hgt)));
      sent = draw(image, c.x * image.width, c.y * image.height, w, hgt, k).toDataURL("image/jpeg", 0.92);
    }
    busy = new AbortController();
    const { signal } = busy;
    render();
    try {
      const request = buildRequest({
        assay, seriesId: state.series, image: sent, instruction,
        previous: changeText ? proposal : null, change: changeText,
      });
      const reply = await readImage(getKey(), request, { signal });
      if (signal.aborted) return;
      if (!reply.standards.length && !reply.samples.length && !reply.buffer) {
        error = `No readings were found. ${reply.comments || "Try cropping the image, or say where the readings are."}`;
      } else {
        proposal = reply;
        change = "";
      }
    } catch (err) {
      if (!signal.aborted) error = err.message;
    } finally {
      busy = null;
      if (dialog.isConnected) render();
    }
  }

  // ---- Check the values ----

  function reviewView() {
    const count = h("p", { className: "small", role: "status" });
    const recount = () => {
      const n = dialog.querySelectorAll(".ai-table td.doubt").length;
      count.textContent = n ? `${n} highlighted ${n === 1 ? "cell needs" : "cells need"} checking.` : "No cells were flagged, but misread digits can look normal. Compare every value.";
      count.className = n ? "small flag" : "small";
    };
    queueMicrotask(recount);
    const cell = (row, get, set, label, why) => {
      const td = h("td", { className: "cell" });
      const input = h("input", {
        type: "text", value: get(), "aria-label": label, autocomplete: "off", spellcheck: false, disabled: !!busy,
        oninput: () => {
          set(input.value);
          mark(true);
          recount();
        },
      });
      // Editing a cell counts as checking it; only real problems stay flagged.
      const mark = (edited) => {
        const reason = why(edited);
        td.classList.toggle("doubt", !!reason);
        td.title = reason ?? "";
      };
      td.append(input);
      mark(false);
      return td;
    };
    const readings = (row, n, label) =>
      Array.from({ length: n }, (_, i) => {
        const td = cell(row, () => row.r[i], (v) => { row.r[i] = v; row.unsure[i] = false; }, `${label}, replicate ${i + 1}`, () => doubt(row.r[i], row.unsure[i]));
        if (row.x[i]) td.classList.add("excluded");
        return td;
      });
    const labelCell = (row, field, label, bad) =>
      cell(row, () => row[field], (v) => { row[field] = v; row.unsureLabel = false; }, label,
        () => bad(row[field]) ?? (row.unsureLabel ? "DeepSeek was unsure of this row" : null));
    const remove = (rows, i) =>
      h("td", { className: "tight" }, h("button", {
        className: "remove", title: "Remove row", "aria-label": "Remove row", disabled: !!busy,
        onclick: () => {
          rows.splice(i, 1);
          render();
        },
      }, "✕"));
    const table = (heads, rows) =>
      h("div", { className: "scroll" }, h("table", { className: "ai-table" },
        h("thead", {}, h("tr", {}, heads.map((t) => h("th", { scope: "col" }, t)))), h("tbody", {}, rows)));

    const { standards, samples, buffer } = proposal;
    const nStd = replicates(standards);
    const nSam = replicates([...samples, ...(buffer ? [buffer] : [])]);
    const reps = (n) => Array.from({ length: n }, (_, i) => `Rep ${i + 1}`);
    const isConc = (v) => (parseNumber(v) >= 0 && parseNumber(v) !== null ? null : "Enter a concentration, or this row is not used");
    const isDilution = (v) => (parseNumber(v) > 0 ? null : "Enter a dilution factor");

    return [
      h("div", { className: "ai-review" },
        h("a", { href: sent, target: "_blank", className: "ai-image", onclick: (e) => { e.preventDefault(); e.currentTarget.classList.toggle("zoomed"); }, title: "Click to zoom" },
          h("img", { src: sent, alt: "The image that was read" })),
        h("div", { className: "stack ai-values" },
          [proposal.comments && `DeepSeek says: ${proposal.comments}`, ...proposal.problems].filter(Boolean).map((t) => h("p", { className: "info small" }, t)),
          count,
          standards.length > 0 && h("strong", {}, "Standards"),
          standards.length > 0 && table(["BSA (µg/mL)", ...reps(nStd), ""], standards.map((s, i) =>
            h("tr", {}, labelCell(s, "conc", `Standard ${i + 1}, concentration`, isConc), readings(s, nStd, `Standard ${i + 1}`), remove(standards, i)))),
          (samples.length > 0 || buffer) && h("strong", {}, "Samples"),
          (samples.length > 0 || buffer) && table(["Sample", ...reps(nSam), "Dilution", ""], [
            ...(buffer ? [h("tr", {}, h("td", {}, "Sample buffer blank"), readings(buffer, nSam, "Sample buffer blank"), h("td", { colSpan: 2 }))] : []),
            ...samples.map((s, i) =>
              h("tr", {},
                labelCell(s, "name", `Sample ${i + 1}, name`, () => null), readings(s, nSam, `Sample ${i + 1}`),
                cell(s, () => s.df, (v) => (s.df = v), `Sample ${i + 1}, dilution`, () => isDilution(s.df)), remove(samples, i))),
          ]))),
      h("div", {},
        h("label", { className: "label", htmlFor: "ai-change" }, "Something wrong? Correct it above, or describe the change"),
        h("div", { className: "row nowrap" },
          h("input", {
            id: "ai-change", className: "field", type: "text", value: change, disabled: !!busy,
            placeholder: "For example: rows C to F are samples, not standards",
            oninput: (e) => (change = e.target.value),
            onkeydown: (e) => e.key === "Enter" && change.trim() && ask(change),
          }),
          h("button", { className: "btn", disabled: !!busy, onclick: () => change.trim() && ask(change) }, "Ask again"))),
      busy
        ? actions()
        : h("div", { className: "row" },
            h("button", { className: "btn primary", onclick: accept }, "Use these values"),
            h("button", { className: "btn", onclick: () => { proposal = null; error = null; render(); } }, "Back to image")),
    ];
  }

  function accept() {
    const { standards, samples } = proposal;
    const parts = [
      standards.length && `${standards.length} standard${standards.length === 1 ? "" : "s"}`,
      samples.length && `${samples.length} sample${samples.length === 1 ? "" : "s"}`,
      proposal.buffer && "a sample buffer blank",
    ].filter(Boolean);
    onAccept(applyProposal(state, assay, proposal), `Filled in ${parts.join(" and ")} from the image.`);
    dialog.close();
  }
}
