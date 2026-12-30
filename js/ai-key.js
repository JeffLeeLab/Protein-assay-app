// The user's DeepSeek key. It is kept in this browser and sent only to DeepSeek.
//
// A lab setup link carries the key after "#". Browsers do not send that part to
// the web server, and it is removed from the address bar as soon as it is read.

const STORE = "protein-assay-app:deepseek-key";
let memory = null; // used when the browser refuses storage

export const looksLikeKey = (key) => /^sk-[\x21-\x7e]{10,200}$/.test(key);

export function getKey() {
  try {
    return localStorage.getItem(STORE) ?? memory;
  } catch {
    return memory;
  }
}

export function setKey(key) {
  memory = key;
  try {
    if (key) localStorage.setItem(STORE, key);
    else localStorage.removeItem(STORE);
  } catch {
    // Kept in memory until the page closes.
  }
}

export const setupLink = (key) => `${location.origin}${location.pathname}#key=${encodeURIComponent(key)}`;

/** Read a setup link if the page was opened with one. Returns a message, or null. */
export function readSetupLink() {
  const match = location.hash.match(/^#key=(.*)$/);
  if (!match) return null;
  history.replaceState(null, "", location.pathname + location.search);
  let key = "";
  try {
    key = decodeURIComponent(match[1]).trim();
  } catch {
    // Damaged link: handled as an invalid key below.
  }
  if (!looksLikeKey(key)) return "That setup link is incomplete. Ask for it again, and copy the whole link.";
  const old = getKey();
  if (old && old !== key && !confirm("Replace the DeepSeek key saved in this browser with the one from this link?")) {
    return "Kept the DeepSeek key you already had.";
  }
  setKey(key);
  return "Setup complete. You can now use Fill from image in this browser.";
}
