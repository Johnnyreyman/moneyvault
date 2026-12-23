"""Integration test: CSV import, reconcile, paycheck+monthly budgets, vault download & reopen."""
import os, sys, subprocess, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
PORT = 8768
PW = "integration-pass-123"

def main():
    csv_path = os.path.join(DATA, "bank_sample.csv")
    with open(csv_path, "w") as f:
        f.write("Date,Description,Debit,Credit\n")
        f.write("2026-09-02,Whole Foods,83.21,\n")
        f.write("2026-09-03,ACME Payroll,,1450.00\n")
        f.write("2026-09-05,Starbucks,6.10,\n")

    server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=ROOT,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.1)
    errs = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page()
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)

            base = f"http://127.0.0.1:{PORT}/index.html"
            page.goto(base, wait_until="networkidle")

            # --- create vault, dismiss wizard ---
            page.click("#btn-new-vault")
            page.fill("#input-lock-pass", PW)
            page.fill("#input-lock-pass2", PW)
            page.click("#btn-lock-submit")
            page.wait_for_selector(".modal input", timeout=5000)
            page.fill(".modal input", "Integration Vault")
            page.click(".modal .btn-primary")
            page.wait_for_selector(".wizard-card", timeout=10000)
            page.evaluate("MV.store.data.meta.wizardComplete = true; document.getElementById('wizard').classList.add('hidden');")
            page.wait_for_timeout(300)

            # --- add two accounts via accounts view ---
            page.click(".nav-item[data-view='accounts']")
            page.wait_for_timeout(300)
            for name, typ, bal in [("Main Checking", "checking", 2000), ("Visa Card", "credit", -300)]:
                page.click("text=+ Add account")
                page.wait_for_selector(".modal")
                page.fill(".modal #name", name)
                page.fill(".modal #openingBalance", str(bal))
                page.select_option(".modal #type", typ)
                page.click(".modal .btn-primary")
                page.wait_for_timeout(250)
            body = page.locator("#view").inner_text()
            assert "Main Checking" in body and "Visa Card" in body, "accounts missing"

            # --- CSV import into checking ledger ---
            page.click("text=Main Checking")
            page.wait_for_timeout(350)
            page.click("text=Import CSV")
            page.wait_for_selector(".modal")
            page.set_input_files(".dropzone input[type=file]", csv_path)
            page.wait_for_selector("#csv-mapping:not(.hidden)", timeout=5000)
            page.wait_for_timeout(300)
            page.click(".modal .btn-primary")
            page.wait_for_timeout(500)
            ledger = page.locator("#view").inner_text()
            assert "Whole Foods" in ledger, "CSV row missing after import"
            assert "ACME Payroll" in ledger
            assert "1450.00" in ledger or "$1,450.00" in ledger

            # --- reconcile ---
            page.click("text=Reconcile")
            page.wait_for_selector(".modal")
            page.fill(".modal #rec-start", "2000")
            page.fill(".modal #rec-end", "3360.69")
            page.click(".modal .btn-primary")
            page.wait_for_timeout(400)

            # --- budget: paycheck tab, add income source ---
            page.click(".nav-item[data-view='budget']")
            page.wait_for_timeout(250)
            page.click("text=💵 By paycheck")
            page.wait_for_timeout(250)
            page.click("text=+ Add income source")
            page.wait_for_selector(".modal")
            page.fill(".modal #s-name", "Main job")
            page.fill(".modal #s-amount", "1500")
            page.select_option(".modal #s-freq", "biweekly")
            page.fill(".modal #s-next", U_iso_in_month())
            page.click(".modal .btn-primary")
            page.wait_for_timeout(500)
            body = page.locator("#view").inner_text()
            assert "Main job" in body or "Paycheck" in body, "income source not rendered"

            # --- plan paycheck allocations from the whole-month category list ---
            for idx, amount in [(0, "650"), (1, "200")]:
                page.locator(".add-category-btn").first.click()
                page.wait_for_selector(".modal #bpp-cat")
                page.select_option(".modal #bpp-cat", index=idx)
                page.fill(".modal #bpp-total", amount)
                page.click(".modal .btn-primary")
                page.wait_for_timeout(400)
            plan_text = page.locator("#view").inner_text()
            assert "$850.00 planned" in plan_text or "Planned: $850.00" in plan_text or "850.00" in plan_text, "paycheck plan totals missing"

            # --- whole-month roll-up shows planned ---
            assert "Whole-month roll-up" in plan_text

            # --- monthly tab ---
            page.click("text=📅 Whole month")
            page.wait_for_timeout(250)
            page.fill(".plan-input >> nth=0", "700")
            page.dispatch_event(".plan-input >> nth=0", "change")
            page.wait_for_timeout(500)
            mo = page.locator("#view").inner_text()
            assert "700.00" in mo or "$700.00" in mo, "monthly planned not saved"

            # --- download vault and reopen ---
            with page.expect_download() as dl:
                page.evaluate("MV.store.downloadVault()")
            download = dl.value
            vault_path = os.path.join(DATA, "out.mvault")
            download.save_as(vault_path)

            page2 = browser.new_page()
            page2.on("pageerror", lambda e: errs.append(str(e)))
            page2.goto(base, wait_until="networkidle")
            page2.set_input_files("#file-open-lock", vault_path)
            page2.wait_for_selector("#lock-password:not(.hidden)", timeout=5000)
            vault_name = page2.text_content("#lock-vault-name")
            assert "Integration Vault" in vault_name, "vault name not shown"
            page2.fill("#input-lock-pass", PW)
            page2.click("#btn-lock-submit")
            page2.wait_for_selector("#view-title", timeout=15000)
            page2.click(".nav-item[data-view='accounts']")
            page2.wait_for_timeout(400)
            body2 = page2.locator("#view").inner_text()
            assert "Main Checking" in body2 and "Visa Card" in body2, "reopened vault lost accounts"
            page2.click("text=Main Checking")
            page2.wait_for_timeout(400)
            body3 = page2.locator("#view").inner_text()
            assert "Whole Foods" in body3 and "ACME Payroll" in body3, "reopened vault lost imported txns"

            print("INTEGRATION PASSED")
            browser.close()
    finally:
        server.terminate()

    if errs:
        print("--- page errors ---")
        for e in errs[:20]:
            print(e)
        sys.exit(1)
    print("No JS page errors.")

def U_iso_in_month():
    import datetime
    now = datetime.date.today()
    nxt = now + datetime.timedelta(days=3)
    return nxt.strftime("%Y-%m-%d")

if __name__ == "__main__":
    main()