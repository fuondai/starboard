"""The whole meeting flow with two separate browser contexts and the fake AI provider."""
import time

from playwright.sync_api import expect, sync_playwright

from common import Server, browser, card, create_room, hold_talk, join_room, page_in, tone, type_idea, open_chat, voice_place

VI = "Nên khảo sát sinh viên trước."
EN = "We should interview users first."
results = []


def step(name):
    results.append(name)
    print(f"PASS {len(results):2d} {name}", flush=True)


def received(page):
    return page.evaluate("window.starboard.receivedBytes()")


def check_audio(speaker, listener, label):
    time.sleep(0.6)
    idle_a = received(listener)
    time.sleep(1.0)
    idle_b = received(listener)
    assert idle_b - idle_a < 200, f"audio arrives while nobody talks: {idle_a} -> {idle_b}"
    speaker.get_by_test_id("talk").hover()
    speaker.mouse.down()
    time.sleep(1.8)
    during = received(listener)
    speaker.mouse.up()
    assert during - idle_b > 2000, f"no audio while talking: {idle_b} -> {during}"
    time.sleep(1.2)
    after_a = received(listener)
    time.sleep(1.2)
    after_b = received(listener)
    assert after_b - after_a < 200, f"audio keeps arriving after release: {after_a} -> {after_b}"
    print(f"     audio {label}: idle +{idle_b - idle_a} B, talking +{during - idle_b} B, after release +{after_b - after_a} B")


def main():
    server = Server()
    errors = []
    try:
        with sync_playwright() as p:
            b = browser(p, tone())
            a = page_in(b, server.url, errors=errors, label="A")
            expect(a.locator(".home-actions button")).to_have_count(2)
            expect(a.locator(".home-actions button").first).to_have_text("Tạo cuộc họp")
            code = create_room(a, "Linh")
            step(f"create meeting {code}")
            expect(a.get_by_test_id("fake-banner")).to_be_visible()

            ali = page_in(b, server.url, lang="en", errors=errors, label="B")
            ali.locator(".home-actions .btn.secondary").click()
            ali.locator("input[name=meeting-id]").fill("ZZZ-2222-ZZ")
            ali.locator("input[name=name]").fill("Ali")
            ali.locator("button[type=submit]").click()
            expect(ali.get_by_role("alert")).to_contain_text("No meeting has this ID")
            expect(ali.locator("input[name=name]")).to_have_value("Ali")
            expect(ali.locator("input[name=meeting-id]")).to_have_value("ZZZ-2222-ZZ")
            step("wrong ID shows an inline error and keeps the input")

            ali.locator("input[name=meeting-id]").fill("  " + code.lower().replace("-", " ") + " ")
            ali.locator(".mic-check .btn").click()
            ali.locator(".meter").wait_for()
            ali.locator("button[type=submit]").click()
            ali.get_by_test_id("room-id").wait_for()
            expect(a.get_by_test_id("person")).to_have_count(2)
            expect(ali.get_by_test_id("person")).to_have_count(2)
            step("join by ID (lower case, spaces)")

            voice_place(a, True, False)
            expect(a.locator("[data-testid=person][data-voice=connected]")).to_have_count(1, timeout=15000)
            expect(ali.locator("[data-testid=person][data-voice=connected]")).to_have_count(1, timeout=15000)
            step("WebRTC voice connected both ways")

            a.get_by_test_id("talk").hover()
            a.mouse.down()
            expect(ali.get_by_test_id("caption")).to_contain_text("Nên", timeout=5000)
            expect(ali.locator("[data-testid=person].speaking")).to_have_count(1)
            time.sleep(1.2)
            a.mouse.up()
            step("live caption and speaking state on the other side")

            expect(card(ali, EN)).to_have_count(1)
            expect(card(ali, EN)).to_contain_text(VI)
            expect(card(a, VI)).to_have_count(1)
            expect(card(a, VI)).not_to_contain_text(EN)
            step("voice card: translated text with original for Ali, original only for Linh")

            ali.get_by_test_id("room-id").hover()
            ali.keyboard.down("Space")
            time.sleep(1.5)
            ali.keyboard.up("Space")
            expect(ali.get_by_test_id("card")).to_have_count(2)
            expect(a.get_by_test_id("card")).to_have_count(2)
            expect(a.locator(".edge-label.same")).to_contain_text("Cùng ý với 1")
            expect(ali.locator(".edge-label.same")).to_contain_text("Agrees with 1")
            step("talk with Space, 'Agrees with' link on both screens")

            boxes = [c.bounding_box() for c in a.get_by_test_id("card").all()]
            (x, y) = boxes
            assert x["x"] + x["width"] <= y["x"] or y["x"] + y["width"] <= x["x"] or x["y"] + x["height"] <= y["y"] or y["y"] + y["height"] <= x["y"], f"cards overlap {boxes}"
            step("cards do not overlap")

            check_audio(a, ali, "A to B")
            check_audio(ali, a, "B to A")
            step("inbound-rtp bytes grow while talking and stop on release")
            expect(a.get_by_test_id("card")).to_have_count(4)

            a.locator(".board-controls button").nth(2).click()
            time.sleep(0.5)
            expect(a.locator(".edge-label.same").first).to_be_visible()
            count = ali.locator(".edge-label").count()
            ali.locator(".board-controls button").nth(2).click()
            time.sleep(0.5)
            ali.locator(".edge-remove").first.click()
            expect(ali.locator(".edge-label")).to_have_count(count - 1)
            expect(a.locator(".edge-label")).to_have_count(count - 1)
            step("remove a link, removed on both")

            mine = a.get_by_test_id("card").filter(has_text="Linh").first
            mine.get_by_role("button", name="Sửa").click()
            a.locator(".card textarea").fill("Mình không nên làm app điện thoại, làm web thôi.")
            a.locator(".card textarea").press("Enter")
            expect(card(ali, "We should not build a phone app")).to_have_count(1)
            assert ali.get_by_test_id("card").filter(has_text="Ali").get_by_role("button", name="Edit").count() > 0
            assert ali.get_by_test_id("card").filter(has_text="Linh").get_by_role("button", name="Edit").count() == 0
            step("edit own card, translation reruns; others' cards have no edit button")
            type_idea(ali, "Let's build a mobile app.")
            expect(ali.locator(".edge-label.conflict").first).to_contain_text("Disagrees with")
            expect(ali.locator(".topic-state.conflict").first).to_contain_text("Still in conflict")
            expect(a.locator(".edge-label.conflict").first).to_contain_text("Trái ý")
            step("typed idea, 'Conflict' link on both")

            count = a.get_by_test_id("card").count()
            type_idea(a, "Mình đặt phòng họp cho thứ Ba nhé.")
            expect(ali.get_by_test_id("topic").filter(has_text="Other matters")).to_have_count(1)
            topics = ali.get_by_test_id("topic").count()
            time.sleep(1)
            a.locator(".board-controls button").nth(2).click()
            time.sleep(0.6)
            box = card(a, "đặt phòng họp").locator("header").bounding_box()
            target = a.get_by_test_id("topic").first.bounding_box()
            a.mouse.move(box["x"] + 40, box["y"] + 8)
            a.mouse.down()
            a.mouse.move(target["x"] + 60, box["y"] + 30, steps=12)
            a.mouse.up()
            expect(ali.get_by_test_id("topic")).to_have_count(topics - 1)
            expect(ali.get_by_test_id("card")).to_have_count(count + 1)
            step("drag a card to another topic: it is filed there for everyone, the empty topic goes away")

            expect(ali.get_by_test_id("web-panel")).to_have_count(0)
            a.get_by_test_id("web-panel").locator(".web-result").filter(has_text="Google Maps").click()
            expect(a.get_by_test_id("web-panel")).to_have_count(0)
            expect(ali.locator(".attached-link")).to_contain_text("Phòng họp gần VinUni")
            assert "google.com/maps/search" in ali.locator(".attached-link").get_attribute("href")
            expect(ali.locator(".attached-remove")).to_have_count(0)
            a.locator(".attached-remove").click()
            expect(ali.locator(".attached-link")).to_have_count(0)
            step("web suggestion: only the author is asked, the choice shows for everyone and can be removed")

            open_chat(a)
            open_chat(ali)
            a.locator("input[name=chat]").fill("Chào bạn")
            a.locator("input[name=chat]").press("Enter")
            expect(ali.get_by_test_id("message")).to_contain_text("[EN] Chào bạn")
            expect(ali.get_by_test_id("message")).to_contain_text("Chào bạn")
            ali.locator("input[name=chat]").fill("Hello team")
            ali.locator("input[name=chat]").press("Enter")
            expect(a.get_by_test_id("message").nth(1)).to_contain_text("[VI] Hello team")
            a.get_by_test_id("theme").click()
            a.locator("[data-look=aurora]").click()
            a.get_by_label("Chữ lớn").check()
            a.keyboard.press("Escape")
            expect(a.locator(".look-menu")).to_have_count(0)
            assert a.evaluate("[document.documentElement.dataset.theme, document.documentElement.dataset.text, localStorage.getItem('starboard.theme')]") == ["aurora", "large", "aurora"]
            assert ali.evaluate("document.documentElement.dataset.theme") == "night"
            step("appearance: colours and text size change for one person only and are remembered")

            step("translated chat both ways")

            first = a.get_by_test_id("message").first
            first.hover()
            first.get_by_role("button", name="Sửa").click()
            first.locator("input").fill("Chào cả nhóm")
            first.locator("input").press("Enter")
            expect(ali.get_by_test_id("message").first).to_contain_text("[EN] Chào cả nhóm")
            assert ali.get_by_test_id("message").first.get_by_role("button", name="Edit").count() == 0
            step("fix own chat message, translated again; nobody else can")

            type_idea(a, "Thêm ảnh vào trang web đó.")
            expect(a.locator(".edge-label.builds").first).to_contain_text("Phát triển từ")
            expect(ali.locator(".edge-label.builds").first).to_contain_text("Builds on")
            step("'Builds on' link on both")

            type_idea(a, "Gấp lắm, deadline là thứ sáu nhé.")
            pressing = card(ali, "deadline")
            expect(pressing.locator(".mark.urgent")).to_have_text("Urgent")
            expect(pressing.locator(".mark.important")).to_have_text("Important")
            assert "dates=20270108T170000" in pressing.locator(".calendar").get_attribute("href")
            expect(ali.locator(".topic-state.urgent").first).to_have_text("1 urgent")
            pressing.hover()
            pressing.get_by_role("button", name="Urgent").click()
            expect(card(a, "deadline").locator(".mark.urgent")).to_have_count(0)
            expect(card(a, "deadline").locator(".mark.important")).to_have_text("Quan trọng")
            step("urgent and important marks with a calendar link; anyone can correct a mark")

            ali.get_by_role("tab", name="Notes").click()
            expect(ali.get_by_test_id("notes")).to_contain_text("Not assigned", timeout=8000)
            expect(ali.get_by_test_id("notes")).to_contain_text("The team shared")
            step("notes write themselves after a few ideas")

            a.get_by_role("tab", name="Cây ý tưởng").click()
            ali.get_by_role("tab", name="Idea tree").click()
            a.get_by_role("button", name="Cập nhật ngay").click()
            expect(ali.get_by_test_id("idea").filter(has_text="Chào cả nhóm").first).to_be_visible()
            relations = a.locator(".idea-relation").count()
            links = a.locator(".edge-label").count()
            card_child = a.locator(".idea:has(button.idea-text) .idea-relation").first
            card_child.hover()
            card_child.get_by_role("button").click()
            expect(ali.locator(".edge-label")).to_have_count(links - 1)
            chat_child = ali.locator(".idea:has(p.idea-text) .idea-relation").first
            chat_child.hover()
            chat_child.get_by_role("button").click()
            expect(a.locator(".idea-relation")).to_have_count(relations - 2)
            a.get_by_role("button", name="Cập nhật ngay").click()
            time.sleep(1)
            expect(a.locator(".idea-relation")).to_have_count(relations - 2)
            expect(ali.locator(".idea-relation")).to_have_count(relations - 2)
            step("idea tree of cards and chat; a cut link is gone for both, on the board too, and stays away")
            open_chat(ali)

            ali.get_by_test_id("point").click()
            expect(a.get_by_test_id("hand")).to_contain_text("1")
            a.get_by_test_id("point").click()
            expect(ali.get_by_test_id("hand")).to_have_count(2)
            hold_talk(ali, 1.0)
            expect(a.get_by_test_id("hand")).to_have_count(1)
            step("hand signal in order, cleared when the person speaks")
            open_chat(a)
            a.locator("input[name=chat]").fill("Mình nhắn ở đây nhé")
            a.locator("input[name=chat]").press("Enter")
            expect(a.get_by_test_id("hand")).to_have_count(0)
            step("a chat message lowers the hand")

            a.get_by_role("tab", name="Biên bản").click()
            a.get_by_role("button", name="Cập nhật ngay").click()
            expect(a.get_by_test_id("notes")).to_contain_text("Chưa giao ai")
            expect(a.get_by_test_id("notes")).to_contain_text("Chưa có hạn")
            ali.get_by_role("tab", name="Notes").click()
            expect(ali.get_by_test_id("notes")).to_contain_text("Not assigned")
            a.get_by_test_id("notes").get_by_role("button", name="Thẻ 1").first.click()
            step("notes in both languages with source cards")

            cards = a.get_by_test_id("card").count()
            a.get_by_test_id("talk").click()  # quick tap locks
            expect(a.get_by_test_id("talk")).to_have_class("talk locked")
            time.sleep(1.2)
            a.get_by_test_id("talk").click()
            expect(a.get_by_test_id("card")).to_have_count(cards + 1)
            step("tap to lock, tap to send")

            voice_place(a, True, True)
            a.get_by_test_id("talk").hover()
            a.mouse.down()
            expect(ali.get_by_test_id("talk")).to_be_disabled()
            expect(ali.get_by_test_id("talk")).to_contain_text("Linh is speaking")
            time.sleep(0.8)
            a.mouse.up()
            expect(ali.get_by_test_id("talk")).to_be_enabled()
            step("same room mode: one speaker at a time")
            voice_place(a, True, False)

            time.sleep(1.5)  # let the last card arrive before counting
            cards = a.get_by_test_id("card").count()
            ali.reload()
            ali.get_by_test_id("room-id").wait_for()
            expect(ali.get_by_test_id("card")).to_have_count(cards)
            expect(ali.get_by_test_id("person")).to_have_count(2)
            expect(a.get_by_test_id("person")).to_have_count(2)
            expect(ali.get_by_test_id("person").filter(has_text="Ali")).to_contain_text("you")
            expect(a.locator("[data-testid=person][data-voice=connected]")).to_have_count(1, timeout=15000)
            expect(ali.get_by_test_id("talk")).to_contain_text("Hold to talk")
            ali.mouse.click(5, 300)
            time.sleep(0.5)
            check_audio(ali, a, "B to A after refresh")
            check_audio(a, ali, "A to B after refresh")
            step("refresh restores the same person, board and voice")

            a.context.set_offline(True)
            expect(a.get_by_test_id("connection")).to_contain_text("Mất mạng")
            type_idea(ali, "We need a better title.")
            time.sleep(1)
            a.context.set_offline(False)
            expect(a.get_by_test_id("connection")).to_contain_text("Đã kết nối", timeout=15000)
            expect(card(a, "better title")).to_have_count(1)
            expect(a.get_by_test_id("person")).to_have_count(2)
            expect(a.locator("[data-testid=person][data-voice=connected]")).to_have_count(1, timeout=20000)
            step("offline then online: same person, missed card arrives, voice reconnects")

            screen = page_in(b, f"{server.url}/r/{code}/screen", errors=errors, label="screen")
            expect(screen.get_by_test_id("screen-card")).to_have_count(a.get_by_test_id("card").count())
            expect(screen.locator("input, textarea")).to_have_count(0)
            expect(screen.get_by_test_id("screen-card").first).to_contain_text("We should")
            expect(a.get_by_test_id("person")).to_have_count(2)
            step("projector view, read only, both languages")

            third = page_in(b, f"{server.url}/r/{code}?debug=1", errors=errors, label="C")
            expect(third.locator("input[name=meeting-id]")).to_have_value(code)
            third.locator("input[name=name]").fill("Linh")
            third.locator("button[type=submit]").click()
            expect(third.get_by_test_id("card")).to_have_count(a.get_by_test_id("card").count())
            expect(third.get_by_test_id("debug")).to_be_visible()
            expect(a.get_by_test_id("person")).to_have_count(3)
            third.get_by_role("button", name="Rời họp").click()
            expect(third.locator(".home-actions button")).to_have_count(2)
            expect(a.get_by_test_id("person")).to_have_count(2)
            step("invite link prefills the ID, late joiner sees history, leave removes them")

            server.stop()
            expect(a.get_by_test_id("connection")).to_contain_text("Đang kết nối lại", timeout=10000)
            server.start()
            expect(a.get_by_test_id("ended")).to_contain_text("máy chủ đã khởi động lại", timeout=15000)
            expect(ali.get_by_test_id("ended")).to_contain_text("the server restarted", timeout=15000)
            step("server restart: clear message on both")
            a.get_by_role("button", name="Về trang chính").click()
            expect(a.locator(".home-actions button")).to_have_count(2)
            b.close()

            silent = browser(p, tone("silent.wav", 0.0))
            quiet = page_in(silent, server.url, errors=errors, label="silent")
            create_room(quiet, "Im")
            hold_talk(quiet, 1.0)
            expect(quiet.get_by_test_id("toast")).to_contain_text("Không nghe thấy")
            expect(quiet.get_by_test_id("card")).to_have_count(0)
            step("silent press makes no card")
            silent.close()
    finally:
        server.stop()
    # Errors caused on purpose (offline, server restart) are expected.
    unexpected = [e for e in errors if not any(x in e for x in ("WebSocket", "ERR_INTERNET_DISCONNECTED", "ERR_CONNECTION_REFUSED"))]
    print("browser errors:", unexpected or "none")
    assert not unexpected
    print(f"flow: {len(results)} steps passed")


if __name__ == "__main__":
    main()
