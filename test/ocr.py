"""OCR test: Tesseract.js receives a receipt PNG, extracts merchant/amount/date."""
import os, sys, subprocess, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RECEIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "receipt.png")
PORT = 8771
PW = "ocr-pass-123456"

def main():
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=ROOT,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.1)
    errs = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(args=["--no-sandbox"])
            page = b.new_page()
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="networkidle")

            page.click("#btn-new-vault")
            page.fill("#input-lock-pass", PW)
            page.fill("#input-lock-pass2", PW)
            page.click("#btn-lock-submit")
            page.wait_for_selector(".modal input", timeout=5000)
            page.fill(".modal input", "OCR Vault")
            page.click(".modal .btn-primary")
            page.wait_for_selector(".wizard-card", timeout=10000)
            page.evaluate("MV.store.data.meta.wizardComplete=true; document.getElementById('wizard').classList.add('hidden')")
            page.wait_for_timeout(250)

            page.click(".nav-item[data-view='receipts']")
            page.wait_for_timeout(300)
            page.set_input_files("#receipt-input", RECEIPT)

            # wait for OCR to complete (poll the store)
            got = False
            for _ in range(90):
                time.sleep(1)
                rec = page.evaluate("MV.store.data.receipts.length ? MV.store.data.receipts[0] : null")
                if rec and rec.get("merchant"):
                    got = True
                    break
            assert got, "OCR did not complete in 90s"
            rec = page.evaluate("MV.store.data.receipts[0]")
            print("merchant:", repr(rec.get("merchant")))
            print("amount  :", rec.get("amount"))
            print("date    :", rec.get("date"))
            print("confidence:", rec.get("confidence"))
            print("ocrText[:200]:", (rec.get("ocrText") or "").replace(chr(10), " | ")[:200])
            assert "ACME" in (rec.get("merchant") or ""), "merchant not recognized"
            assert abs(float(rec.get("amount") or 0) - 42.35) < 8.0, "amount not recognized"
            print("OCR PASSED")
            b.close()
    finally:
        server.terminate()

    if errs:
        print("--- page errors ---")
        for e in errs[:20]:
            print(e)
        sys.exit(1)

if __name__ == "__main__":
    main()