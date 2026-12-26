"""The word filter: on for everyone at first, and each person can turn it off. With the simulated AI."""
import sys

from playwright.sync_api import expect, sync_playwright

from common import Server, browser, card, create_room, join_room, open_chat, page_in, tone, type_idea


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
            linh = page_in(b, server.url, lang="vi", errors=errors, label="linh")
            ali = page_in(b, server.url, lang="en", errors=errors, label="ali")
            code = create_room(linh, "Linh", mic=False)
            join_room(ali, code, "Ali", mic=False)

            type_idea(ali, "This shit map is for a noob")
            expect(card(linh, "s••• map is for a n•••")).to_be_visible()
            expect(card(ali, "s••• map is for a n•••")).to_be_visible()
            for page in (linh, ali):
                assert "noob" not in page.locator(".board").inner_text() and "shit" not in page.locator(".board").inner_text()
            card(ali, "s••• map").hover()
            card(ali, "s••• map").get_by_role("button", name="Edit", exact=True).click()
            expect(ali.locator(".card textarea")).to_have_value("This shit map is for a noob")
            ali.get_by_role("button", name="Cancel").click()
            step("Swear words are hidden for everyone, in translations and titles too, and the author still edits the real text")

            type_idea(ali, "You are useless, go home")
            folded = linh.get_by_test_id("card").filter(has=linh.get_by_test_id("attack"))
            expect(folded).to_contain_text("nhắm vào một người")
            assert "useless" not in folded.inner_text()
            expect(ali.get_by_test_id("attack")).to_contain_text("reword")
            linh.wait_for_timeout(600)
            folded.get_by_role("button", name="Vẫn xem").click()
            expect(linh.locator(".board")).to_contain_text("useless")
            step("Words aimed at a person are folded away, and only their author is asked to reword them")

            open_chat(linh)
            linh.locator("input[name=chat]").fill("Đéo hiểu bản đồ này")
            linh.locator("input[name=chat]").press("Enter")
            expect(linh.get_by_test_id("message")).to_contain_text("Đ••• hiểu")
            linh.get_by_role("button", name="Cài đặt", exact=True).click()
            linh.get_by_label("Lọc từ nhạy cảm và lời xúc phạm").uncheck()
            expect(linh.get_by_test_id("message")).to_contain_text("Đéo hiểu")
            expect(card(linh, "noob")).to_be_visible()
            expect(card(ali, "noob")).to_have_count(0)
            linh.reload()
            expect(card(linh, "noob")).to_be_visible()
            step("Each person turns the filter off for themselves, and the choice stays after a refresh")

            assert not errors, errors
            step("No errors in any browser")
            b.close()
    finally:
        server.stop()


if __name__ == "__main__":
    sys.exit(main())
