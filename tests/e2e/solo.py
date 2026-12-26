"""Solo mode in a real browser, with the simulated AI. The speech detector is replaced, so the test decides when somebody speaks."""
import sys
import time
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

from common import Server, browser, page_in, tone

# Takes the place of the script from jsDelivr. window.speak(seconds, voice) plays sound chunks to the app at once.
DETECTOR = """
window.vad = { MicVAD: { new: async (options) => {
  window.speak = (seconds, voice) => {
    for (let i = 0; i < seconds / 0.032; i++) {
      const chunk = new Float32Array(512).fill(0).map((_, k) => voice ? 0.3 * Math.sin(k / 5) : 0);
      options.onFrameProcessed({ isSpeech: voice ? 0.95 : 0.02 }, chunk);
    }
  };
  return { start: async () => {}, destroy: async () => { window.speak = null; } };
} } };
"""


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
            a = page_in(b, server.url, lang="vi", errors=errors, label="solo")
            a.context.grant_permissions(["microphone", "clipboard-read", "clipboard-write"])
            blocked = {"on": True}
            a.route("**/cdn.jsdelivr.net/**", lambda r: r.abort() if blocked["on"] else r.fulfill(
                content_type="text/javascript", headers={"Access-Control-Allow-Origin": "*"}, body=DETECTOR if "bundle.min" in r.request.url else ""))
            cards = a.get_by_test_id("solo-card")
            status = a.get_by_test_id("solo-status")
            listen = a.get_by_test_id("listen")
            missed = a.get_by_role("button", name="Vừa bỏ lỡ gì?")

            a.locator(".home-solo").click()
            expect(a).to_have_url(server.url + "/solo")
            expect(a.get_by_role("button", name="Tạo bảng")).to_be_disabled()
            expect(missed).to_be_disabled()
            a.go_back()
            expect(a.locator(".home h1")).to_be_visible()
            a.go_forward()
            a.reload()
            expect(a.get_by_text("Chưa có thẻ nào")).to_be_visible()
            step("open from the start page, back button and refresh work")

            listen.click()
            expect(status).to_contain_text("Không tải được bộ nhận giọng nói")
            blocked["on"] = False
            listen.click()
            expect(listen).to_contain_text("Dừng nghe")
            step("no internet for the detector: a clear message, then it works")

            missed.click()
            expect(status).to_contain_text("Chưa nghe rõ lời nào")
            a.evaluate("speak(2, true)")
            expect(a.locator(".solo-level")).to_contain_text("Có tiếng nói")
            a.evaluate("speak(4.2, false)")
            expect(a.locator(".solo-level")).to_contain_text("Yên lặng")
            expect(cards).to_have_count(1)
            expect(status).to_contain_text("Có 1 thẻ mới")
            for text in ("Quan trọng", "Có bài quiz chương năm.", "Ôn chương năm để làm quiz", "ngày mai, 2 giờ chiều", "C201", "Nghe được"):
                expect(cards.first).to_contain_text(text)
            step("speech makes a card by itself after a pause")

            query = parse_qs(urlparse(cards.first.locator("a").get_attribute("href")).query)
            tomorrow = a.evaluate("(() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); })()")
            assert query["dates"] == [f"{tomorrow}T140000/{tomorrow}T150000"], query
            assert query["location"] == ["C201"] and query["action"] == ["TEMPLATE"], query
            # The quiz is tomorrow at 14:00, so it is urgent only from 14:00 today.
            expect(cards.first.locator(".mark.urgent")).to_have_count(1 if datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).hour >= 14 else 0)
            expect(cards.first.locator(".mark.important")).to_have_count(1)
            step("Google Calendar link has the day, one hour and the room")

            a.get_by_label("Tự làm thẻ khi có người nói").uncheck()
            a.evaluate("speak(2, true); speak(5, false)")
            time.sleep(1)
            expect(cards.first).not_to_contain_text("Đã nhắc")
            missed.click()
            expect(cards.first).to_contain_text("Đã nhắc 2 lần")
            expect(cards.first).to_contain_text("Đã đổi ngày")
            expect(cards.first).to_contain_text("ngày kia, 3 giờ chiều")
            expect(cards.first).to_contain_text("C201")
            expect(cards).to_have_count(1)
            step("automatic cards off: only the button sends; the repeat updates the card and marks the new date")

            a.route("**/api/solo", lambda r: r.fulfill(status=503, json={"error": "busy"}))
            a.evaluate("speak(2, true)")
            missed.click()
            expect(status).to_contain_text("AI đang bận")
            a.unroute("**/api/solo")
            missed.click()
            expect(cards.first).to_contain_text("Đã nhắc 3 lần")
            step("when the AI fails the speech is kept and can be sent again")

            a.locator("input[name=note]").fill("Mang theo máy tính")
            a.locator("input[name=note]").press("Enter")
            a.locator(".solo-talk summary").click()
            expect(a.locator(".solo-talk")).to_contain_text("Ghi chú của bạn Mang theo máy tính")
            expect(a.locator(".solo-talk")).to_contain_text("Quiz dời sang ngày kia")
            step("own note and everything heard")

            a.get_by_role("button", name="Tạo bảng").click()
            sheet = a.get_by_test_id("sheet")
            expect(sheet).to_contain_text("Chương năm: sắp xếp")
            expect(sheet.locator(".sheet-steps li")).to_have_count(3)
            a.locator("input[name=note]").fill("Xem lại quick sort")
            a.locator("input[name=note]").press("Enter")
            expect(a.get_by_role("button", name="Cập nhật bảng (1 mục mới)")).to_be_enabled()
            a.get_by_role("button", name="Chép nội dung").click()
            expect(status).to_contain_text("Đã chép")
            copied = a.evaluate("navigator.clipboard.readText()")
            assert copied.startswith("# Chương năm: sắp xếp\n\n## Merge sort hoạt động thế nào\n1. Chia đôi danh sách"), copied
            step("whiteboard with a diagram, new notes counted, copied as Markdown")

            a.emulate_media(media="print")
            expect(sheet).to_be_visible()
            for hidden in (".solo-cards", ".solo-dock", ".solo > .topbar"):
                expect(a.locator(hidden)).to_be_hidden()
            a.emulate_media(media="screen")
            step("print shows only the page")

            a.get_by_role("button", name="EN", exact=True).click()
            expect(sheet).to_contain_text("Chapter five: sorting")
            expect(cards.first).to_contain_text("There is a quiz on chapter five.")
            expect(cards.first).to_contain_text("Said 3 times")
            listen.click()
            expect(listen).to_contain_text("Start listening")
            a.reload()
            expect(cards).to_have_count(1)
            expect(sheet).to_contain_text("Chapter five: sorting")
            step("language switch, stop, and everything is back after a refresh")

            a.get_by_role("button", name="Clear everything").click()
            a.get_by_role("button", name="Cancel").click()
            expect(cards).to_have_count(1)
            a.get_by_role("button", name="Clear everything").click()
            a.get_by_role("button", name="Delete", exact=True).click()
            expect(cards).to_have_count(0)
            expect(sheet).to_have_count(0)
            a.reload()
            expect(a.get_by_text("No cards yet")).to_be_visible()
            step("clear asks first, then deletes for good")

            real = [e for e in errors if "ERR_FAILED" not in e and "503" not in e]
            print("browser errors:", real or "none")
            print(f"solo: {steps} steps passed")
            return 1 if real else 0
    finally:
        server.stop()


if __name__ == "__main__":
    sys.exit(main())
