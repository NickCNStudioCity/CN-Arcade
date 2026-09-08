# CNArcade

A fullscreen kiosk front-end for a Windows arcade cabinet: a tile launcher for your
games/apps/websites, a physical "Home" button that returns you to the launcher from
anywhere, and a controller-combo-gated Settings menu.

## Running it

```bash
npm install
npm start
```

`npm start` opens the launcher fullscreen immediately (kiosk mode — no window
border, no taskbar, no Alt+F4). The very first time, add something to launch
via the Settings combo below.

## How arcade buttons are handled

Almost all USB arcade encoders (Ultimarc I-PAC, Zero Delay boards, Xin-Mo, etc.)
emulate a **keyboard** by default — each button just sends a normal key press.
CNArcade is built around that:

- **Home button**: bind it to any single spare button/key in Settings. It's
  registered as a Windows-wide hotkey (via Electron's `globalShortcut`), so it
  works even while a game or app is running fullscreen and has focus — no
  need to alt-tab back.
- **Settings combo**: bind 2+ buttons that must be held together for about a
  second to open Settings. This only needs to work while the launcher itself
  is on screen, so it's detected locally in the launcher window.
- **Tile navigation**: arrow keys (or your encoder's D-pad buttons) move the
  highlighted tile, Enter/your "confirm" button launches it.
- **Bonus**: if your controller shows up as an actual Windows *joystick/gamepad*
  (not keyboard-emulation mode), the D-pad/left-stick and button A also
  navigate and launch the tile grid via the standard Gamepad API. This does
  **not** cover Home/Settings, since a joystick's input can't be read while
  another app has OS focus — only keyboard-style buttons can.

If your encoder can be switched between "joystick mode" and "keyboard mode"
(most cheap boards can, via a small config utility that ships with them),
use keyboard mode for at least two spare buttons so Home and the Settings
combo are reliable.

**Recovery override**: `Ctrl+Alt+Shift+S` on a real keyboard always opens
Settings, in case a combo binding gets lost or misconfigured.

## Adding apps and websites

Open Settings (combo or the keyboard override), then:

- **+ Add Application** — browse to an `.exe`/`.lnk`/`.bat`, optionally add
  launch arguments and a working directory.
- **+ Add Website** — give it a name and a URL; it opens in its own fullscreen
  kiosk window.

When you launch something, the launcher hides itself. Pressing Home (or just
closing the app normally) brings the launcher back. "Close the running
app/game when Home is pressed" (on by default) force-closes the whole process
tree of a launched application so you don't leave games running in the
background — turn it off if you'd rather Home just bring the launcher to the
front without touching what's running underneath.

## Appearance

Settings → Appearance lets you:

- **Logo** — an image shown centered at the top of the launcher.
- **Wallpaper** — a background image behind the tile grid (auto-dimmed for
  contrast).

Both are stored directly inside your config file as embedded images, so
there's nothing extra to keep track of — moving or deleting the original
file you picked won't break anything.

Tile icons are handled per app/website in its Add/Edit dialog:

- Adding an **Application** auto-extracts that program's own icon from its
  `.exe` — nothing to do.
- **Choose Custom Icon…** in that dialog lets you override it (also the only
  icon source for websites, which have no `.exe` to pull from).

## Starting at Windows boot

The "Launch CNArcade full screen when Windows starts" toggle in Settings uses
Electron's built-in Windows startup registration — no extra tooling needed.
It's on by default. This only behaves correctly for the **packaged/installed**
app (see below); when running from source it points at your dev checkout.

## Building an installer

```bash
npm run dist
```

This uses `electron-builder` to produce a Windows NSIS installer in `dist/`.
Install that on the cabinet PC once, then enable the startup toggle in
Settings.

## Notes / design choices

- Kiosk windows intercept the close event so a stray Alt+F4 or accidental
  click doesn't dump you to the desktop; the only way to fully exit is
  **Settings → Quit CNArcade**.
- Config (your app list and key bindings) lives in
  `%APPDATA%/CNArcade/config.json`.
- Launched websites/apps open in their own fullscreen window; the launcher
  itself is simply hidden while they run, not closed.
