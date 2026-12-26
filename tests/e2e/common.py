"""Helpers for the browser tests: a server process of our own, fake microphone audio, common steps."""
import math
import os
import socket
import struct
import subprocess
import tempfile
import time
import urllib.request
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TMP = Path(tempfile.mkdtemp(prefix="starboard-e2e-"))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def tone(name="tone.wav", amplitude=0.4, seconds=4):
    path = TMP / name
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(48000)
        w.writeframes(b"".join(
            struct.pack("<h", int(32767 * amplitude * math.sin(2 * math.pi * 440 * i / 48000)))
            for i in range(48000 * seconds)))
    return path


class Server:
    """Runs the app on a free port. Only this process is ever stopped."""

    def __init__(self, provider="fake", port=None, extra=None):
        self.port = port or free_port()
        self.url = f"http://localhost:{self.port}"
        self.env = {k: v for k, v in os.environ.items() if not k.startswith(("GEMINI", "LIVEKIT", "FIREBASE", "STARBOARD", "GOOGLE_APPLICATION"))}
        # Empty values win over anything in a local .env file, so tests never reach a real service.
        for key in ("GEMINI_API_KEY", "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "FIREBASE_SERVICE_ACCOUNT_PATH"):
            self.env[key] = ""
        self.env["PORT"] = str(self.port)
        if provider:
            self.env["STARBOARD_PROVIDER"] = provider
        self.env.update(extra or {})
        self.log = open(TMP / f"server-{self.port}-{provider}.log", "a")
        self.process = None
        self.start()

    def start(self):
        self.process = subprocess.Popen(
            ["node", "--import", "tsx", "server/index.ts"], cwd=ROOT, env=self.env, stdout=self.log, stderr=subprocess.STDOUT)
        for _ in range(150):
            try:
                urllib.request.urlopen(f"{self.url}/api/health", timeout=1)
                return
            except OSError:
                if self.process.poll() is not None:
                    break
                time.sleep(0.1)
        raise RuntimeError(f"server did not start, see {self.log.name}")

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            self.process.wait(timeout=10)


def browser(playwright, audio):
    return playwright.chromium.launch(args=[
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        f"--use-file-for-fake-audio-capture={audio}",
        "--autoplay-policy=no-user-gesture-required",
    ])


def page_in(b, url, width=1280, height=720, lang=None, errors=None, label=""):
    context = b.new_context(viewport={"width": width, "height": height}, permissions=["microphone"])
    if lang:
        context.add_init_script(f"if (!localStorage.getItem('starboard.lang')) localStorage.setItem('starboard.lang', '{lang}')")
    page = context.new_page()
    page.set_default_timeout(10000)
    if errors is not None:
        page.on("pageerror", lambda e: errors.append(f"{label}: {e}"))
        page.on("console", lambda m: m.type == "error" and errors.append(f"{label}: {m.text}"))
    page.goto(url)
    return page


def create_room(page, name, lang="Tiếng Việt", mic=True, country=""):
    page.locator(".home-actions .btn.primary").click()
    page.locator("select[name=language]").select_option({"Tiếng Việt": "vi", "English": "en"}.get(lang, lang))
    if country:
        page.locator("select[name=country]").select_option(country)
    page.locator("input[name=name]").fill(name)
    if mic:
        page.locator(".mic-check .btn").click()
        page.locator(".meter").wait_for()
    page.locator("button[type=submit]").click()
    page.get_by_test_id("room-id").wait_for()
    return page.get_by_test_id("room-id").inner_text()


def join_room(page, code, name, lang="English", mic=True, country=""):
    page.locator(".home-actions .btn.secondary").click()
    page.locator("input[name=meeting-id]").fill(code)
    page.locator("select[name=language]").select_option({"Tiếng Việt": "vi", "English": "en"}.get(lang, lang))
    if country:
        page.locator("select[name=country]").select_option(country)
    page.locator("input[name=name]").fill(name)
    if mic:
        page.locator(".mic-check .btn").click()
        page.locator(".meter").wait_for()
    page.locator("button[type=submit]").click()
    page.get_by_test_id("room-id").wait_for()


def type_idea(page, text):
    page.locator("input[name=idea]").fill(text)
    page.locator("input[name=idea]").press("Enter")


def card(page, text):
    return page.get_by_test_id("card").filter(has_text=text)


def hold_talk(page, seconds):
    button = page.get_by_test_id("talk")
    button.hover()
    page.mouse.down()
    time.sleep(seconds)
    page.mouse.up()


def voice_place(page, vi, together):
    """Changes where the team sits, in the settings."""
    page.get_by_role("button", name="Cài đặt" if vi else "Settings", exact=True).click()
    name = ("Cùng một phòng" if together else "Mỗi người một nơi") if vi else ("In one room" if together else "In different places")
    page.get_by_role("button", name=name, exact=True).click()
    page.keyboard.press("Escape")


def open_chat(page):
    page.locator(".dock-side.end .control").first.click()
