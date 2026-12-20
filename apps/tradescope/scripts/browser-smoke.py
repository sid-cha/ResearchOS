"""Run against local production builds; requires Python Playwright + Chromium."""
import os
from playwright.sync_api import sync_playwright, expect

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
        assert nav.locator("details > summary").all_text_contents() == expected
        assert nav.locator("details[open]").count() == 1
        assert page.locator("#portfolioRisk").evaluate("(e) => e.open")
        page.locator("#journalReload").click()
        expect(page.locator("#journalSummary")).to_contain_text("Revision")
        assert page.locator("#journalFields").is_enabled()
        page.goto(web, wait_until="domcontentloaded")
        if width <= 700:
            page.get_by_role("button", name="Workspaces", exact=True).click()
        nav = page.get_by_role("navigation", name="Workspaces", exact=True)
        assert len(nav.get_by_role("button").all()) == 7
        assert nav.evaluate("(e) => getComputedStyle(e).flexDirection === 'column'")
        expect(page.get_by_role("heading", name="Market Pulse", exact=True)).to_be_visible()
        assert nav.locator("button[aria-expanded=true]").count() == 0
        nav.get_by_role("button", name="Markets", exact=False).click()
        expect(nav.get_by_role("link", name="Company Explorer")).to_be_visible()
        nav.get_by_role("button", name="Markets", exact=False).click()
        assert not nav.get_by_role("link", name="Company Explorer").is_visible()
        assert page.get_by_role("region", name="Company research results").count() == 0
        page.get_by_role("searchbox", name="Research a company").fill("NVIDIA")
        page.get_by_role("button", name="Run research", exact=True).click()
        expect(page.get_by_role("heading", name="NVIDIA NVDA")).to_be_visible(timeout=30000)
        expect(page.get_by_text("DISABLED", exact=True).first).to_be_visible()
        page.get_by_role("button", name="Clear research").click()
        assert page.get_by_role("heading", name="NVIDIA NVDA").count() == 0

        expect(page.get_by_role("heading", name="What could happen next?")).to_be_visible()
        for heading in ["Global Event Impact Map", "Dynamic Causal Network", "Market & Sector Heatmaps", "Emerging Trend Radar", "Forward Scenario Engine", "Precursor & Early-Warning Monitor", "Historical Analogue Visualizer", "Market Briefing", "Prediction Accuracy Tracker", "Event-Driven Alerts"]:
            expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
        expect(page.get_by_text("No geolocated observations", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="Evidence & Research Operations", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Replay as of cutoff")).to_be_visible()
        expect(page.get_by_role("combobox", name="Event layer")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        page.goto(web + "/?asOf=2026-01-01T00%3A00", wait_until="domcontentloaded")
        expect(page.get_by_role("heading", name="Historical knowledge boundary")).to_be_visible()
        expect(page.get_by_text("Historical archive as of", exact=False)).to_be_visible()
        assert not page.get_by_role("button", name="Create alert rule").is_visible()
        page.goto(web, wait_until="domcontentloaded")
        if width <= 700:
            page.get_by_role("button", name="Workspaces", exact=True).click()
        nav = page.get_by_role("navigation", name="Workspaces", exact=True)
        nav.get_by_role("button", name="Investigations", exact=False).click()
        nav.get_by_role("link", name="Investigations", exact=True).click()
        page.get_by_role("heading", name="Investigations", exact=True).wait_for()
        assert page.get_by_text("Investigations are currently unavailable.").is_visible() or page.get_by_text("Sign in through your research workspace to view investigations.").is_visible()
        page.goto(web + "/portfolio", wait_until="domcontentloaded")
        expect(page.get_by_role("heading", name="Portfolio", exact=True)).to_be_visible()
        expect(page.get_by_text("Portfolio unavailable.", exact=False)).to_be_visible()
        page.get_by_role("link", name="Account & access", exact=False).click()
        expect(page.get_by_role("heading", name="Account")).to_be_visible()
        expect(page.get_by_text("Sign-in is unavailable until an identity provider is configured.")).to_be_visible()
        print(f"PASS {width}x{height}: navigation, local journal, hosted fail-closed investigation")
        page.close()
    browser.close()
