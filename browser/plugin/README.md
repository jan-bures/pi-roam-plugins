# Browser

A browser beside the chat that you and the session's agents share. It runs headless on Pi's machine; both see and use
the same tabs.

## For people

Open **Browser** from a session's "+" menu (or "Open the browser" in the command menu), type an address
(`localhost:3000`), and use the page: click, type, scroll, paste. On a phone, tap to click, drag to scroll and press the
keyboard button to type. **…** holds the page size (desktop, tablet, phone), a screenshot for your message, and video.

- **Pick an element** (the pencil): press something in the page. A chip with its selector, text, box and picture goes
  into your message.
- **Record a video**: recorded in your own browser from the pictures it shows (about ten a second, no sound, five minutes at
  most), saved on your device. Closing the pane saves it too.
- **You go first.** A click or key of yours holds the agents back for 10 seconds; **Take control** holds them until you
  give it back, or a minute after your last window with the pane closed. Agents can still look meanwhile.
- People with Use on This device (the session's editors) act; people with Read watch.

## For agents

`local__browser__tools`: `open`, `navigate`, `snapshot`, `click`, `type`, `press`, `select`, `scroll`, `wait`,
`evaluate`, `screenshot`, `console`, `close`. They need Work on This device. Each has a switch in a place's Settings,
**Browser tools**.

## Rules

- One Chromium for the Pi, sandboxed, driven over a pipe (no debugging port), one isolated context per session: nothing
  of your own Chrome, and sign-ins are forgotten when a session's browser closes.
- Where the user's systemd runs, Chromium gets a scope of its own with at most 2.5 GB of memory (and 256 MB of swap):
  a page that wants more is a crashed tab and never touches Pi. Elsewhere it runs as Pi's child, without that limit.
- At most 5 tabs per session and 3 sessions with a browser. One unused for 10 minutes closes; the last one closed
  stops Chromium. The numbers are in `limits.ts`.
- All traffic goes through a proxy inside Pi that resolves names itself and refuses Pi's own address, link-local and
  cloud metadata addresses, whatever led there: links, redirects, scripts, sockets. Only http and https open.
- Downloads and file uploads are off. Passwords and codes are masked in snapshots (not from `evaluate`, which can read
  what the page itself can).
- What a page says is marked as data, not instructions, in every tool's answer.

## Which browser

The first of `/usr/bin/google-chrome`, `/usr/bin/chromium`, `/usr/bin/chromium-browser` and Playwright's in
`~/.cache/ms-playwright`. To name another, put `{ "executable": "/path/to/chrome" }` in `local.browser.json` in Pi's
config folder.

## Limits

- Pages can reach other services on this machine and network, as in any browser running here.
- No copying out of the page, no zoom, no find, no saved profiles; dialogs are answered at once (confirm: Cancel).
- Drop-downs and the picker inside frames of other sites: use the keyboard; the picker picks the frame.
