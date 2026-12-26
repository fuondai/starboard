"""No key and no fake AI, then LiveKit and Firestore configured but broken."""
import time

from playwright.sync_api import expect, sync_playwright

from common import Server, browser, card, create_room, hold_talk, join_room, page_in, tone, type_idea, open_chat, voice_place
from flow import check_audio


def main():
    errors = []
    with sync_playwright() as p:
        b = browser(p, tone())

        server = Server(provider=None)
        try:
            a = page_in(b, server.url, errors=errors, label="A")
            code = create_room(a, "Linh")
            expect(a.get_by_test_id("key-banner")).to_contain_text("GEMINI_API_KEY")
            ali = page_in(b, server.url, lang="en", errors=errors, label="B")
            join_room(ali, code, "Ali")
            type_idea(a, "Nên khảo sát sinh viên trước.")
            expect(card(ali, "Nên khảo sát")).to_contain_text("Not translated")
            open_chat(a)
            open_chat(ali)
            a.locator("input[name=chat]").fill("Xin chào")
            a.locator("input[name=chat]").press("Enter")
            expect(ali.get_by_test_id("message")).to_contain_text("Xin chào")
            voice_place(a, True, False)
            expect(a.locator("[data-testid=person][data-voice=connected]")).to_have_count(1, timeout=15000)
            check_audio(a, ali, "no key, A to B")
            hold_talk(a, 1.0)
            expect(a.get_by_test_id("toast")).to_contain_text("Chưa có key")
            expect(ali.get_by_test_id("card")).to_have_count(1)
            print("PASS no key: rooms, voice, typing and chat work; speech explains the missing key")
            a.context.close()
            ali.context.close()
        finally:
            server.stop()

        server = Server(extra={
            "LIVEKIT_URL": "ws://127.0.0.1:9", "LIVEKIT_API_KEY": "test", "LIVEKIT_API_SECRET": "x" * 40,
            "FIREBASE_SERVICE_ACCOUNT_PATH": "./secrets/does-not-exist.json",
        })
        try:
            a = page_in(b, server.url, label="C")
            code = create_room(a, "Linh")
            expect(a.get_by_test_id("storage-banner")).to_be_visible()
            expect(a.get_by_test_id("toast")).to_contain_text("LiveKit", timeout=40000)
            ali = page_in(b, server.url, lang="en", label="D")
            join_room(ali, code, "Ali")
            voice_place(a, True, False)
            expect(a.locator("[data-testid=person][data-voice=connected]")).to_have_count(1, timeout=20000)
            check_audio(a, ali, "after LiveKit failure, A to B")
            hold_talk(a, 1.5)
            expect(card(ali, "We should interview users first.")).to_have_count(1)
            print("PASS broken LiveKit switches to the mesh; broken Firestore keeps the meeting in memory with a notice")
        finally:
            server.stop()
        b.close()
    print("browser errors (no-key run):", errors or "none")
    assert not errors


if __name__ == "__main__":
    main()
