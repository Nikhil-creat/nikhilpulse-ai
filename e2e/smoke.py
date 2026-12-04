"""Browser smoke test against a running stack:  pip install playwright && playwright install chromium && python e2e/smoke.py"""
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.getenv("WEB_URL", "http://localhost:3000")
SHOTS = os.getenv("SHOTS", "")

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def shot(name: str, full: bool = False) -> None:
        if SHOTS:
            page.screenshot(path=f"{SHOTS}/{name}.png", full_page=full)

    def nav(name: str) -> None:
        page.get_by_role("navigation", name="Main").get_by_role("link", name=name).click()

    page.goto(BASE)
    page.get_by_text("Smart Reminder").wait_for()
    page.get_by_role("button", name="Load demo data").click()
    page.get_by_text("DEMO DATA").wait_for()
    page.wait_for_timeout(2500)
    shot("command")
    page.get_by_role("button", name="Start Sprint").click()
    page.get_by_role("button", name="Pause Sprint").wait_for()
    page.get_by_role("button", name="3. Blur Lockout").click()
    page.get_by_role("button", name="Save & Activate Protocol").click()
    page.get_by_text("Protocol saved").wait_for()
    assert page.get_by_text("Protocol saved").evaluate("e => getComputedStyle(e).position") == "fixed"
    gear = page.get_by_role("button", name="API and profile").bounding_box()
    sprint = page.get_by_role("button", name="Pause Sprint").bounding_box()
    assert abs(gear["y"] - sprint["y"]) < 4, "header actions wrapped"

    page.keyboard.press("Control+k")
    page.get_by_label("Search commands").fill("break")
    page.keyboard.press("Enter")
    page.get_by_text("Rest your eyes").wait_for()
    page.locator("button:has-text('Complete break'):enabled").click(timeout=40000)

    nav("AI Coach (RAG)")
    page.get_by_role("button", name="Optimize Schedule for Coding").click()
    page.get_by_role("button", name="Approve & apply").click()
    page.wait_for_timeout(800)
    shot("coach")
    nav("Insights")
    page.get_by_text("Strain forecast").wait_for()
    page.get_by_role("button", name="Generate briefing").click()
    page.get_by_text("Offline • rules").first.wait_for()
    shot("insights", True)
    nav("Eye Lab")
    page.get_by_role("button", name="Start drill").click()
    page.wait_for_timeout(1500)
    shot("eyelab")
    nav("Analytics")
    page.get_by_text("fatigue heatmap").wait_for()
    with page.expect_download() as download:
        page.get_by_role("button", name="PDF Wellness Report").click()
    assert download.value.suggested_filename.endswith(".pdf")
    page.wait_for_timeout(800)
    shot("analytics", True)
    for name in ("Vision Lab (CNN)", "Circadian & Rules", "Team Wellness"):
        nav(name)
        page.wait_for_timeout(500)

    for width in (390, 768, 1280):
        page.set_viewport_size({"width": width, "height": 844})
        for path in ("/", "/insights", "/eyelab", "/coach", "/analytics"):
            page.goto(BASE + path)
            page.wait_for_timeout(1200)
            overflow = page.evaluate("document.documentElement.scrollWidth - innerWidth")
            assert overflow <= 0, f"{path} overflows by {overflow}px at {width}px"
            if width == 390 and path == "/":
                shot("mobile")
    browser.close()

if errors:
    sys.exit(f"Page errors: {errors}")
print("SMOKE OK")
