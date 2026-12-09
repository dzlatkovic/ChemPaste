# ChemPaste

Share chemical structures and reactions as links. Inspired by
[topaz/paste](https://github.com/topaz/paste).

Draw in [Ketcher](https://github.com/epam/ketcher), click **Copy link** and send it.
The drawing is compressed into the part of the URL after `#`. Browsers never send
that part to a server, so nothing is stored or uploaded anywhere. The site is just
static files.

## Using it

- **Draw** a structure or reaction, or paste SMILES, InChI, molfile or CDXML text.
  To add a reagent, draw it over the arrow. Use the **T** tool for conditions such as
  "reflux, 2 h". **Try an example** shows both.
- **Copy link** copies a link that contains the drawing.
- **Opening a link** shows the drawing as a picture fitted to the screen, on phones
  too. Pinch, scroll or drag to zoom and pan. **Edit drawing** opens it in the editor.
- **Export** has **Copy SMILES** (reaction SMILES keep the reagents) and
  **Copy CDXML** (ChemDraw's format).

**ChemDraw:** paste SMILES with Edit → Paste Special → SMILES; newer versions also
accept a plain Ctrl+V. Ketcher's own Ctrl+C drops reagents when pasted into ChemDraw.
To go from ChemDraw to ChemPaste, use Edit → Copy As → SMILES in ChemDraw, then
press Ctrl+V here.

## Deploy on GitHub Pages

`docs/` holds a ready-built copy of the site:

1. Push this folder to the `main` branch of a GitHub repository.
2. Go to **Settings → Pages → Deploy from a branch → `main` / `/docs`**.
3. The site goes live at `https://<user>.github.io/<repo>/`.

Alternatively, move `deploy.yml` to `.github/workflows/` and choose **Source: GitHub
Actions**. GitHub then builds the site on every push, and `docs/` isn't needed.

## Run locally

Without Node.js, serve the prebuilt site over http. Opening `index.html` directly
from disk doesn't work, because browsers block the WASM engine there.

```powershell
cd docs
python -m http.server 8000      # open http://localhost:8000/
```

With Node.js:

```bash
npm install
npm run dev                     # development server
npm run build                   # build into dist/, then copy it to docs/
```

## Link format

```
#k1.<base64url>    drawing from the editor
#s.<SMILES>        hand-written link, e.g. #s.CC(=O)Oc1ccccc1C(=O)O
```

`k1` is Ketcher's KET JSON with coordinates rounded to 3 decimals, compressed with
raw deflate using a preset dictionary (`src/dict.js`), then encoded as base64url.
Links come out 2–3 times shorter than with topaz/paste's LZMA: aspirin takes
about 220 characters and a Suzuki coupling about 470.

**Don't change what an existing prefix means.** Editing `src/dict.js` breaks every
`k1` link already shared. For better compression, add `k2` in `src/codec.js` and
keep decoding `k1`.

## Limits

- Links over about 2,000 characters won't fit a QR code; some email clients cut off
  links over about 8,000. The header badge shows the current length.
- Ketcher's **Insert image** tool makes links very long.
- Curved (mechanism) arrows are hidden for now (`HIDDEN_BUTTONS` in `src/main.jsx`).
  Old links containing them still open.
- Anyone with a link can see the drawing. Links aren't encrypted.

## Tests

`tools/e2e.py` (Python + Playwright) checks the built site in a headless browser.
It covers round trips (stereo included), hand-drawn and SMILES links, and
navigation: Back from **Try an example** must leave an empty editor with sharing
disabled. It exits with status 1 if any check fails.

```bash
npm run build && npm run preview &
python3 tools/e2e.py http://localhost:4173/
```

## Credits

Inspired by [**topaz/paste**](https://github.com/topaz/paste) by topaz, which showed
that a sharing service needs no server: the link itself is the storage. Thank you!

Structure editing by [Ketcher](https://github.com/epam/ketcher) and
[Indigo](https://github.com/epam/Indigo) from EPAM Systems.

## Licence

Apache License 2.0 (see `LICENSE`). The bundled Ketcher and Indigo are Apache 2.0;
React and fflate are MIT.
