"""Three people, three languages: nobody ever sees only words they cannot read. With the simulated AI."""
import sys

from playwright.sync_api import expect, sync_playwright

from common import Server, browser, card, create_room, join_room, open_chat, page_in, tone, type_idea

SAID = "Алдымен студенттерден сауалнама алуымыз керек"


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
            aru = page_in(b, server.url, lang="en", errors=errors, label="kazakh")
            maria = page_in(b, server.url, lang="en", errors=errors, label="filipino")
            linh = page_in(b, server.url, lang="vi", errors=errors, label="vietnamese")

            aru.locator(".home-actions .btn.primary").click()
            aru.locator("select[name=language]").select_option("kk")
            expect(aru.locator("select[name=country]")).to_have_value("kz")
            aru.locator(".back").click()
            code = create_room(aru, "Aruzhan", "kk", mic=False)
            join_room(maria, code, "Maria", "English", mic=False, country="ph")
            join_room(linh, code, "Linh", "Tiếng Việt", mic=False)
            for page in (aru, maria, linh):
                expect(page.get_by_test_id("person")).to_have_count(3)
                expect(page.locator(".people .flag")).to_have_count(3)
            step("The country follows the language or is picked, and everyone's flag is shown")

            type_idea(aru, SAID)
            expect(card(maria, "[EN] " + SAID).locator(".card-original")).to_have_text(SAID)
            expect(card(linh, "[VI] " + SAID).locator(".card-original")).to_have_text(SAID)
            expect(card(aru, SAID)).to_be_visible()
            expect(card(aru, SAID).locator(".card-original")).to_have_count(0)
            assert card(maria, SAID).get_by_test_id("flag").get_attribute("alt") == "Kazakhstan"
            step("A Kazakh idea reaches the English reader in English and the Vietnamese reader in Vietnamese, with its flag")

            maria.locator(".topbar select[name=language]").select_option("fil")
            expect(card(maria, "[FIL]")).to_be_visible()
            expect(maria.get_by_test_id("topic").first).to_contain_text("[FIL]")
            step("Changing the language in the room translates earlier ideas and topics")

            for page in (aru, maria, linh):
                open_chat(page)
            maria.locator("input[name=chat]").fill("We should build a website")
            maria.locator("input[name=chat]").press("Enter")
            message = aru.get_by_test_id("message")
            expect(message).to_contain_text("[KK] We should build a website")
            expect(message.locator(".card-original")).to_have_text("We should build a website")
            assert message.get_by_test_id("flag").get_attribute("alt") == "Philippines"
            expect(linh.get_by_test_id("message")).to_contain_text("[VI] We should build a website")
            assert linh.get_by_test_id("message").get_by_test_id("flag").get_attribute("alt") == "Philippines"
            step("Chat messages are translated for everyone and carry the flag")

            maria.get_by_role("button", name="Settings", exact=True).click()
            maria.locator(".popover select[name=country]").select_option("jp")
            expect(linh.get_by_test_id("message").get_by_test_id("flag")).to_have_attribute("alt", "Nhật Bản")
            step("A changed country shows at once, on earlier messages too")

            assert not errors, errors
            step("No errors in any browser")
            b.close()
    finally:
        server.stop()


if __name__ == "__main__":
    sys.exit(main())
