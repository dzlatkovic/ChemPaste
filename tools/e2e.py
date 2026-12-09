# End-to-end tests for the built site (Python + Playwright).
#   npm run build && npm run preview &
#   python3 tools/e2e.py http://localhost:4173/
# Prints PASS/FAIL per check and exits with status 1 if anything failed.
import json, os, sys, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
HERE = os.path.dirname(os.path.abspath(__file__))
CASES = [
  ("aspirin", "CC(=O)Oc1ccccc1C(=O)O"),
  ("suzuki", "Brc1ccc(C(=O)OC)cc1.OB(O)c1ccccc1>>COC(=O)c1ccc(-c2ccccc2)cc1"),
  ("atorvastatin", "CC(C)c1c(C(=O)Nc2ccccc2)c(-c2ccccc2)c(-c2ccc(F)cc2)n1CC[C@@H](O)C[C@@H](O)CC(=O)O"),
  ("vancomycin", "CN[C@H](CC(C)C)C(=O)N[C@H]1C(=O)N[C@@H](CC(N)=O)C(=O)N[C@H]2C(=O)N[C@H]3C(=O)N[C@H](C(=O)N[C@@H](C(=O)O)c4cc(O)cc(O)c4-c4cc3ccc4O)[C@H](O)c3ccc(c(Cl)c3)Oc3cc2cc(c3O[C@@H]2O[C@H](CO)[C@@H](O)[C@H](O)[C@H]2O[C@H]2C[C@](C)(N)[C@H](O)[C@H](C)O2)Oc2ccc(cc2Cl)[C@H]1O"),
]

results = []
def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""))

def ready(pg):
    pg.wait_for_function("window.ketcher", timeout=90000)
    time.sleep(1.5)

def state(pg):
    return pg.evaluate("""() => ({
      hash: location.hash,
      viewer: !!document.querySelector('.viewer'),
      hint: !!document.querySelector('.empty-hint'),
      blank: window.ketcher.editor.struct().isBlank(),
      copyDisabled: document.querySelector('header button.primary').disabled,
    })""")

def assert_cleared(label, pg):
    """After returning to the plain address: editor, no viewer, empty canvas, sharing off."""
    s = state(pg)
    check(f"{label}: URL has no drawing", s["hash"] == "", s)
    check(f"{label}: viewer closed", not s["viewer"], s)
    check(f"{label}: canvas empty", s["blank"], s)
    check(f"{label}: empty hint shown", s["hint"], s)
    check(f"{label}: Generate link disabled", s["copyDisabled"], s)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1400, "height": 850}, permissions=["clipboard-read", "clipboard-write"])
    errors = []
    def page():
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append(str(e)))
        return pg

    # 1. Round trip: make a link, reopen it in a fresh page, same structure.
    links = {}
    for name, smi in CASES:
        pg = page(); pg.goto(BASE); ready(pg)
        pg.evaluate(f"window.ketcher.setMolecule({json.dumps(smi)})"); time.sleep(1.5)
        pg.click("text=Generate link"); pg.wait_for_selector(".linkbar"); time.sleep(0.5)
        url, before = pg.url, pg.evaluate("window.ketcher.getSmiles()")
        links[name] = url.split("#", 1)[1]
        if name == "aspirin":
            shown = pg.input_value(".linkbar-url")
            check("Generate link: strip shows the page's link", shown == url and "#k1." in shown, shown[:80])
            pg.click(".linkbar-copy"); time.sleep(0.5)
            check("Generate link: Copy link copies it", pg.evaluate("navigator.clipboard.readText()") == url)
            check("Generate link: button confirms", "Copied" in pg.inner_text(".linkbar-copy"))
            pg.evaluate("window.ketcher.setMolecule('CC(=O)Oc1ccccc1C(=O)OC')"); time.sleep(1.5)
            newer = pg.input_value(".linkbar-url")
            check("Generate link: strip follows later edits", newer == pg.url and newer != url, newer[:80])
            pg.click(".linkbar-close"); time.sleep(0.3)
            check("Generate link: x closes the strip", pg.query_selector(".linkbar") is None)
        pg.close()
        p2 = page(); p2.goto(url); ready(p2); p2.wait_for_selector(".viewer-img", timeout=30000)
        after = p2.evaluate("window.ketcher.getSmiles()")
        check(f"round trip {name} ({len(url)} chars)", before == after, f"{before} != {after}")
        p2.close()

    # 2. Drawing by hand updates the URL.
    pg = page(); pg.goto(BASE); ready(pg)
    pg.mouse.click(96, 826); time.sleep(0.5)   # ring template in the bottom toolbar
    pg.mouse.click(600, 400); time.sleep(0.5)
    pg.mouse.click(1377, 179); time.sleep(0.3)  # N from the atom bar
    pg.mouse.click(700, 300); time.sleep(1.5)
    check("hand drawing updates URL", "#k1." in pg.url, pg.url)

    # 3. Hand-written SMILES link and an unknown link format.
    pg.goto(BASE + "#s.c1ccccc1O"); ready(pg)
    check("SMILES link opens", pg.evaluate("window.ketcher.getSmiles()") == "c1c(O)cccc1")
    pg.goto(BASE + "#zz.abc"); ready(pg)
    toast = pg.inner_text(".toast") if pg.query_selector(".toast") else ""
    check("unknown link format reported", "Unknown link format" in toast, toast)
    pg.close()

    # 4. Regression (bug of 2026-12-09): open a link in the same tab, press Back.
    #    The empty URL must clear the editor, close the viewer and disable sharing.
    frag = links["suzuki"]
    def open_link(pg):
        pg.evaluate("(f) => { location.hash = f; }", frag)
    pg = page(); pg.goto(BASE); ready(pg)
    open_link(pg); pg.wait_for_selector(".viewer-img"); time.sleep(0.5)
    pg.go_back(); time.sleep(1.5)
    assert_cleared("link then Back", pg)
    pg.evaluate("navigator.clipboard.writeText('UNCHANGED')")
    pg.click("header button.primary", force=True); time.sleep(0.5)  # even a forced click must not copy
    check("link then Back: nothing copied", pg.evaluate("navigator.clipboard.readText()") == "UNCHANGED")

    # 4b. Forward brings the drawing back in the viewer.
    pg.go_forward(); pg.wait_for_selector(".viewer-img", timeout=30000); time.sleep(0.5)
    s = state(pg)
    check("Forward: drawing shown again", s["viewer"] and s["hash"].startswith("#k1.") and not s["blank"], s)

    # 4c. Back after switching to the editor also clears.
    pg.click("text=Edit drawing"); time.sleep(1)
    pg.go_back(); time.sleep(1.5)
    assert_cleared("link, Edit drawing, then Back", pg)
    pg.close()

    # 4d. Back while the link is still loading: the late result must not reappear.
    pg = page(); pg.goto(BASE); ready(pg)
    open_link(pg); pg.go_back(); time.sleep(3)
    assert_cleared("Back during loading", pg)
    pg.close()

    check("no page errors", not errors, "; ".join(errors)[:300])
    b.close()

failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
