"""Run against local production builds; requires Python Playwright + Chromium."""
import os
from playwright.sync_api import sync_playwright

legacy = os.environ.get("TRADESCOPE_BROWSER_ORIGIN", "http://127.0.0.1:18025")
web = os.environ.get("RESEARCHOS_BROWSER_ORIGIN", "http://127.0.0.1:18027")
expected = ["Markets", "Intelligence", "AI Research", "Investigations", "Quant Lab", "Portfolio", "Data Operations"]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None, args=["--no-sandbox"])
    for width, height in [(1440, 900), (768, 1024), (390, 844)]:
        page = browser.new_page(viewport={"width": width, "height": height})
        page.goto(legacy + "/market-hub.html#portfolio", wait_until="domcontentloaded")
        nav = page.get_by_role("navigation", name="Workspaces", exact=True)
        nav.wait_for()
        assert nav.get_by_role("link").all_text_contents() == expected
        assert page.locator("#portfolioRisk").evaluate("(e) => e.open")
        page.locator("#journalReload").click()
        page.wait_for_function("document.querySelector('#journalSummary').textContent.includes('Revision')")
        assert page.locator("#journalFields").is_enabled()
        page.goto(web, wait_until="domcontentloaded")
        nav = page.get_by_role("navigation", name="Workspaces", exact=True)
        assert nav.get_by_role("link").all_text_contents() == expected
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        nav.get_by_role("link", name="Investigations", exact=True).click()
        page.locator("#investigations").get_by_role("link", name="Investigations", exact=True).click()
        page.get_by_role("heading", name="Investigations", exact=True).wait_for()
        assert page.get_by_text("Investigations are currently unavailable.").is_visible() or page.get_by_text("Sign in through your research workspace to view investigations.").is_visible()
        print(f"PASS {width}x{height}: navigation, local journal, hosted fail-closed investigation")
        page.close()
    browser.close()
