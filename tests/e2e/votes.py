"""An idea is a proposal until the team is behind it; polls settle a disagreement. With the simulated AI."""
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
            linh, ali, aru = (page_in(b, server.url, width=1440, height=810, lang=lang, errors=errors, label=label) for lang, label in (("vi", "linh"), ("en", "ali"), ("en", "aru")))
            code = create_room(linh, "Linh", mic=False)
            join_room(ali, code, "Ali", mic=False)
            join_room(aru, code, "Aruzhan", "kk", mic=False)

            type_idea(linh, "Mình rủ cả nhóm đi cà phê ở VinUni")
            idea = card(ali, "cà phê")
            expect(idea.locator(".vote.yes")).to_have_text("1")
            open_chat(ali)
            ali.get_by_role("tab", name="Notes").click()
            ali.locator(".update-bar .btn").click()
            expect(ali.get_by_test_id("proposals")).to_contain_text("cà phê")
            expect(ali.get_by_test_id("agreed").locator("li")).to_have_count(0)
            step("One person's idea is a proposal, not something agreed")

            ali.get_by_test_id("proposals").locator(".vote.yes").click()
            expect(ali.get_by_test_id("agreed")).to_contain_text("cà phê")
            expect(card(linh, "cà phê").locator(".team-agrees")).to_be_visible()
            card(aru, "cà phê").locator(".vote.no").click()
            expect(ali.get_by_test_id("proposals")).to_contain_text("cà phê")
            expect(card(linh, "cà phê").locator(".team-agrees")).to_have_count(0)
            card(aru, "cà phê").locator(".vote.no").click()
            expect(ali.get_by_test_id("agreed")).to_contain_text("cà phê")
            step("Two of three agree: it moves to Agreed at once; one voice against moves it back")

            type_idea(ali, "Let's build a mobile app.")
            expect(card(linh, "Hãy làm một ứng dụng")).to_be_visible()
            type_idea(linh, "Mình không nên làm app điện thoại, làm web thôi.")
            offer = aru.get_by_test_id("poll-offer")
            expect(offer.locator("li")).to_have_count(2)
            linh.get_by_test_id("poll-offer").get_by_role("button", name="Để sau").click()
            expect(linh.get_by_test_id("poll-offer")).to_have_count(0)
            offer.get_by_role("button", name="Create a poll").click()
            expect(offer).to_have_count(0)
            poll = linh.get_by_test_id("poll")
            expect(poll).to_be_visible()
            expect(ali.get_by_test_id("poll-offer")).to_have_count(0)
            step("Two ideas clash: the app offers a poll, one click puts it on everyone's board")

            linh.wait_for_timeout(600)
            poll.locator(".poll-options button").nth(1).click()
            aru.wait_for_timeout(600)
            aru.get_by_test_id("poll").locator(".poll-options button").nth(1).click()
            expect(poll.locator(".won")).to_have_count(1)
            expect(poll).to_contain_text("2/3")
            expect(linh.locator(".topic-state.conflict")).to_have_count(0)
            expect(ali.get_by_test_id("agreed").locator("li")).to_have_count(2)
            step("Two of three choose the same: the poll shows the choice, the disagreement is settled, the notes list it")

            linh.locator(".dock").get_by_role("button", name="Bỏ phiếu").click()
            linh.locator("input[name=poll-question]").fill("Họp ngày nào?")
            linh.locator("input[name=poll-option-1]").fill("Thứ Hai")
            linh.locator("input[name=poll-option-2]").fill("Thứ Ba")
            linh.locator(".poll-form .primary").click()
            own = aru.get_by_test_id("poll").filter(has_text="Họp ngày nào?")
            expect(own).to_contain_text("[KK]")
            aru.wait_for_timeout(600)
            own.get_by_role("button", name="Close poll").click()
            expect(own.locator(".poll-options button").first).to_be_disabled()
            step("Anyone writes a poll in their own language, everyone reads it in theirs, and it can be closed")

            ali.get_by_role("tab", name="Charts").click()
            expect(ali.get_by_test_id("vote-chart").locator("li").first).to_contain_text("Mình rủ cả nhóm")
            expect(ali.get_by_test_id("vote-chart").locator("li").first.locator(".yes")).to_have_text("2")
            ali.get_by_role("button", name="Draw it").click()
            expect(ali.get_by_test_id("sheet").locator(".sheet-diagram")).to_be_visible()
            step("The charts tab shows the support for each idea, and draws the meeting")

            linh.get_by_test_id("qr").click()
            expect(linh.locator(".qr-overlay .qr svg")).to_be_visible()
            expect(linh.locator(".qr-overlay .qr")).to_have_attribute("aria-label", f"{server.url}/r/{code}")
            linh.screenshot(path="/tmp/qr.png")
            linh.keyboard.press("Escape")
            expect(linh.locator(".qr-overlay")).to_have_count(0)
            step("The meeting code opens as a large QR code")

            aru.reload()
            expect(aru.get_by_test_id("poll")).to_have_count(2)
            assert not errors, errors
            step("Votes and polls stay after a refresh; no errors in any browser")
            b.close()
    finally:
        server.stop()


if __name__ == "__main__":
    sys.exit(main())
