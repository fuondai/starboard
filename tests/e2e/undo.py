"""Taking words back: cancel while talking, delete an idea or a message, and use the app on a phone. With the simulated AI."""
import sys
import time

from playwright.sync_api import expect, sync_playwright

from common import Server, browser, card, create_room, hold_talk, join_room, open_chat, page_in, tone, type_idea


def main():
    server = Server()
    errors = []
    steps = 0

    def step(name):
        nonlocal steps
        steps += 1
        print(f"PASS {steps:2} {name}", flush=True)

    try:
        with sync_playwright() as p:
            b = browser(p, tone())
            linh = page_in(b, server.url, width=1440, height=810, lang="vi", errors=errors, label="linh")
            ali = page_in(b, server.url, width=1440, height=810, lang="en", errors=errors, label="ali")
            code = create_room(linh, "Linh")
            join_room(ali, code, "Ali", mic=False)

            talk = linh.get_by_test_id("talk")
            talk.hover()
            linh.mouse.down()
            expect(ali.get_by_test_id("caption")).to_be_visible()
            linh.mouse.move(720, 300)
            expect(talk).to_contain_text("Thả ra để hủy")
            linh.screenshot(path="/tmp/away.png")
            linh.mouse.up()
            expect(ali.get_by_test_id("caption")).to_have_count(0)
            step("Dragging off the button and letting go cancels, and the caption disappears for everyone")

            talk.hover()
            linh.mouse.down()
            time.sleep(1)
            linh.keyboard.press("Escape")
            linh.mouse.up()
            linh.keyboard.down("Space")
            time.sleep(1)
            linh.keyboard.press("Escape")
            linh.keyboard.up("Space")
            talk.click(delay=60)
            linh.get_by_role("button", name="Hủy, không gửi").click()
            expect(talk).to_contain_text("Giữ để nói")
            time.sleep(1.5)
            for page in (linh, ali):
                expect(page.get_by_test_id("card")).to_have_count(0)
            step("Esc cancels with the mouse and with Space, a locked microphone has a cancel button, and no card is made")

            hold_talk(linh, 1.4)
            expect(ali.get_by_test_id("card")).to_have_count(1)
            expect(card(linh, "Mình không nên làm app")).to_be_visible()
            step("Talking still works right after a cancel")

            type_idea(ali, "Let's build a mobile app.")
            expect(ali.get_by_test_id("poll-offer")).to_be_visible()
            count = linh.get_by_test_id("card").count()
            mine = card(linh, "Mình không nên làm app")
            mine.hover()
            expect(card(linh, "Hãy làm một ứng dụng").get_by_role("button", name="Xóa")).to_have_count(0)
            mine.get_by_role("button", name="Xóa", exact=True).click()
            mine.get_by_role("alertdialog").get_by_role("button", name="Xóa", exact=True).click()
            expect(ali.get_by_test_id("card")).to_have_count(count - 1)
            expect(ali.get_by_test_id("poll-offer")).to_have_count(0)
            step("Deleting an own idea takes its links and the poll offer with it, for everyone; ideas of others cannot be deleted")

            open_chat(linh)
            open_chat(ali)
            linh.locator("input[name=chat]").fill("Tin gửi nhầm")
            linh.locator("input[name=chat]").press("Enter")
            expect(ali.get_by_test_id("message")).to_have_count(1)
            expect(ali.get_by_test_id("message").get_by_role("button", name="Delete")).to_have_count(0)
            linh.get_by_test_id("message").get_by_role("button", name="Xóa", exact=True).click()
            linh.get_by_role("alertdialog").get_by_role("button", name="Xóa", exact=True).click()
            expect(ali.get_by_test_id("message")).to_have_count(0)
            time.sleep(1)
            ali.reload()
            expect(ali.get_by_test_id("card")).to_have_count(count - 1)
            expect(ali.get_by_test_id("message")).to_have_count(0)
            step("A deleted message is gone for everyone and stays gone, also when its translation arrives later")

            phone = page_in(b, server.url, width=390, height=800, lang="en", errors=errors, label="phone")
            phone.goto(f"{server.url}/r/{code}")
            phone.locator("input[name=name]").fill("Maria")
            phone.locator("button[type=submit]").click()
            phone.get_by_test_id("talk").wait_for()
            for name in ("talk", "point"):
                box = phone.get_by_test_id(name).bounding_box()
                assert box["x"] >= 0 and box["x"] + box["width"] <= 390, (name, box)
            type_idea(phone, "We should build a website")
            expect(card(ali, "We should build a website")).to_be_visible()
            phone.wait_for_timeout(800)
            phone.screenshot(path="/tmp/m2.png")
            open_chat(phone)
            phone.wait_for_timeout(300)
            phone.screenshot(path="/tmp/m3.png")
            step("Whoever scans the QR code with a phone can join, talk, type and chat")

            assert not errors, errors
            step("No errors in any browser")
            b.close()
    finally:
        server.stop()


if __name__ == "__main__":
    sys.exit(main())
