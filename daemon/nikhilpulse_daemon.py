#!/usr/bin/env python3
"""NikhilPulse OS companion: streams the active window and idle time, shows native notifications.

Keyboard and mouse listeners record only the time of the last event, never keys or positions.

    pip install websockets psutil pynput plyer
    python nikhilpulse_daemon.py --token <DAEMON_TOKEN>
"""
import argparse
import asyncio
import json
import os
import platform
import subprocess
import time

import psutil
import websockets

SYSTEM = platform.system()
MEDIA = ("youtube", "netflix", "vlc", "prime video", "hotstar", "mpv")
last_input = time.monotonic()


def touch(*_args):
    global last_input
    last_input = time.monotonic()


def start_listeners() -> bool:
    try:
        from pynput import keyboard, mouse
        keyboard.Listener(on_press=touch).start()
        mouse.Listener(on_move=touch, on_click=touch, on_scroll=touch).start()
        return True
    except Exception as exc:
        print(f"Idle detection disabled: {exc}")
        return False


def run(*cmd: str) -> str:
    return subprocess.run(cmd, capture_output=True, text=True, timeout=3, check=True).stdout.strip()


def active_window() -> tuple[str, str, bool]:
    """Return (app, title, is_fullscreen)."""
    try:
        if SYSTEM == "Windows":
            import ctypes
            from ctypes import wintypes
            user32 = ctypes.windll.user32
            hwnd = user32.GetForegroundWindow()
            buf = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(hwnd, buf, 512)
            pid = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            rect = wintypes.RECT()
            user32.GetWindowRect(hwnd, ctypes.byref(rect))
            full = rect.right - rect.left >= user32.GetSystemMetrics(0) and rect.bottom - rect.top >= user32.GetSystemMetrics(1)
            return psutil.Process(pid.value).name(), buf.value, full
        if SYSTEM == "Darwin":
            app = run("osascript", "-e", 'tell application "System Events" to get name of first process whose frontmost is true')
            try:
                title = run("osascript", "-e", f'tell application "System Events" to get name of front window of process "{app}"')
            except subprocess.SubprocessError:
                title = ""
            try:
                full = run("osascript", "-e", f'tell application "System Events" to get value of attribute "AXFullScreen" of front window of process "{app}"') == "true"
            except subprocess.SubprocessError:
                full = False
            return app, title, full
        wid = run("xdotool", "getactivewindow")
        title = run("xdotool", "getwindowname", wid)
        app = psutil.Process(int(run("xdotool", "getwindowpid", wid))).name()
        full = "_NET_WM_STATE_FULLSCREEN" in run("xprop", "-id", wid, "_NET_WM_STATE")
        return app, title, full
    except Exception:
        return "unknown", "", False


def notify(title: str, message: str) -> None:
    try:
        from plyer import notification
        notification.notify(title=title, message=message, app_name="NikhilPulse", timeout=8)
    except Exception:
        print(f"[{title}] {message}")


async def sender(ws, interval: int, idle_ok: bool, send_titles: bool):
    while True:
        app, title, full = await asyncio.to_thread(active_window)
        media = full and any(m in f"{app} {title}".lower() for m in MEDIA)
        await ws.send(json.dumps({
            "app": app[:120] or "unknown",
            "title": title[:300] if send_titles else "",
            "seconds": interval,
            "idle_seconds": int(time.monotonic() - last_input) if idle_ok and not media else 0,
            "fullscreen_media": media,
        }))
        await asyncio.sleep(interval)


async def receiver(ws):
    async for raw in ws:
        msg = json.loads(raw)
        if msg.get("type") == "notify":
            await asyncio.to_thread(notify, msg["title"], msg["message"])


async def main(args):
    idle_ok = start_listeners()
    headers = {"x-daemon-token": args.token, "x-daemon-user": args.email}
    while True:
        try:
            async with websockets.connect(args.url, additional_headers=headers) as ws:
                print("Connected to NikhilPulse")
                tasks = [asyncio.create_task(sender(ws, args.interval, idle_ok, not args.no_titles)), asyncio.create_task(receiver(ws))]
                done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                for t in pending:
                    t.cancel()
                for t in done:
                    t.result()
        except (OSError, websockets.WebSocketException) as exc:
            print(f"Disconnected ({type(exc).__name__}); retrying in 5 s")
        await asyncio.sleep(5)


def run_with_tray(args) -> None:
    """Tray icon on the main thread, agent on a worker thread."""
    import threading
    import pystray
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (64, 64), "#05080f")
    draw = ImageDraw.Draw(image)
    draw.ellipse((8, 8, 56, 56), outline="#00f0ff", width=5)
    draw.ellipse((24, 24, 40, 40), fill="#00f0ff")
    threading.Thread(target=lambda: asyncio.run(main(args)), daemon=True).start()
    menu = pystray.Menu(pystray.MenuItem("NikhilPulse daemon running", None, enabled=False),
                        pystray.MenuItem("Quit", lambda icon, _item: icon.stop()))
    pystray.Icon("nikhilpulse", image, "NikhilPulse", menu).run()


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="NikhilPulse OS daemon")
    p.add_argument("--url", default=os.getenv("NIKHILPULSE_WS", "ws://127.0.0.1:8000/ws/daemon"))
    p.add_argument("--token", default=os.getenv("DAEMON_TOKEN", ""), required=not os.getenv("DAEMON_TOKEN"))
    p.add_argument("--email", default="", help="account email when LOCAL_MODE=false")
    p.add_argument("--interval", type=int, default=5)
    p.add_argument("--no-titles", action="store_true", help="send app names only")
    p.add_argument("--tray", action="store_true", help="show a system tray icon (needs pystray and pillow)")
    args = p.parse_args()
    try:
        run_with_tray(args) if args.tray else asyncio.run(main(args))
    except KeyboardInterrupt:
        pass
