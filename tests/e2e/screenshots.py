"""Screenshots for visual review. Usage: python3 tests/e2e/screenshots.py [output folder]"""
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

from common import Server, browser, create_room, hold_talk, join_room, page_in, tone, type_idea, open_chat, voice_place

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "test-results/shots")
OUT.mkdir(parents=True, exist_ok=True)


def shot(page, name):
    time.sleep(0.8)
    page.screenshot(path=str(OUT / f"{name}.png"))
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    if overflow > 0:
        print(f"horizontal overflow of {overflow}px in {name}")


def main():
    server = Server()
    errors = []
    try:
        with sync_playwright() as p:
            b = browser(p, tone())
            a = page_in(b, server.url, errors=errors, label="A")
            shot(a, "01-home")
            a.locator(".home-actions .btn.primary").click()
            a.locator("input[name=name]").fill("Linh")
            a.locator(".mic-check .btn").click()
            a.locator(".meter").wait_for()
            shot(a, "02-create")
            a.locator("button[type=submit]").click()
            a.get_by_test_id("room-id").wait_for()
            code = a.get_by_test_id("room-id").inner_text()
            shot(a, "05-room-empty")

            ali = page_in(b, f"{server.url}/r/{code}", lang="en", errors=errors, label="B")
            ali.locator("input[name=name]").fill("Ali")
            shot(ali, "03-join")
            ali.locator(".mic-check .btn").click()
            ali.locator(".meter").wait_for()
            ali.locator("button[type=submit]").click()
            ali.get_by_test_id("room-id").wait_for()
            minh = page_in(b, f"{server.url}/r/{code}", errors=errors, label="C")
            minh.locator("input[name=name]").fill("Nguyễn Đặng Hoàng Minh")
            minh.locator("button[type=submit]").click()
            minh.get_by_test_id("room-id").wait_for()

            type_idea(a, "Nên khảo sát sinh viên trước.")
            time.sleep(1)
            type_idea(ali, "We should interview users first.")
            time.sleep(1)
            type_idea(a, "Mình không nên làm app điện thoại, làm web thôi.")
            time.sleep(1)
            type_idea(ali, "Let's build a mobile app.")
            time.sleep(1)
            type_idea(minh, "Cái API này bị limit rồi, để em fix sau. Độ lệch chuẩn của kết quả này hơi cao, mình nên đo lại.")
            open_chat(a)
            a.locator("input[name=chat]").fill("Hạn nộp là thứ Bảy nhé")
            a.locator("input[name=chat]").press("Enter")
            minh.get_by_test_id("point").click()
            time.sleep(1.5)
            shot(a, "06-room-cards")
            a.locator(".board-controls button").nth(2).click()
            shot(a, "07-room-all")
            ali.get_by_role("tab", name="Notes").click()
            ali.get_by_role("button", name="Update now").click()
            time.sleep(1)
            ali.get_by_test_id("talk").hover()
            ali.mouse.down()
            time.sleep(1.2)
            shot(ali, "08-room-talking-en")
            ali.mouse.up()
            a.get_by_role("button", name="Cài đặt").click()
            shot(a, "09-settings")
            a.keyboard.press("Escape")

            screen = page_in(b, f"{server.url}/r/{code}/screen", errors=errors, label="screen")
            shot(screen, "10-projector")

            b.close()
    finally:
        server.stop()
    print("saved to", OUT, "errors:", errors or "none")


if __name__ == "__main__":
    main()
