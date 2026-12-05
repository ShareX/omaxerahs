# OmaXerahs

Omarchy plugin that captures a screenshot with Omarchy, then uploads that exact PNG through the native `omaxerahs` CLI to your configured XerahS destination: an **image** destination first, otherwise a **file** destination such as Amazon S3 (the same routing as XerahS; needs `omaxerahs` 0.32.4 or newer).

The panel also lists your 3 newest screenshots from XerahS and ShareX (see [Recent screenshots](#recent-screenshots)).

Version 1 is **explicit capture-and-upload only**. It does not watch directories, does not watch the clipboard, and does not enable automatic upload on install.

Plugin id: `io.github.sharex.omaxerahs`  
IPC target: `omaxerahs`  
License: MIT ([LICENSE](LICENSE))

## Dependencies

This plugin is an adapter. It does not ship XerahS, upload providers, or credentials.

| Dependency | Why |
| --- | --- |
| [Omarchy](https://omarchy.org/) with Quickshell plugins | Host shell (`omarchy plugin add`, bar widget, IPC) |
| Native [XerahS](https://github.com/ShareX/XerahS) (not Flatpak) | Provides `/usr/bin/omaxerahs` |
| `wl-clipboard` | Copies the upload URL with `wl-copy` when that setting is on |

Confirm the CLI is on `PATH`:

```
command -v omaxerahs
```

## Install

```
omarchy plugin add https://github.com/ShareX/omaxerahs.git --enable
```

Nothing is uploaded on install. Automatic directory watching is not present in v1.

## First run

1. Open the XerahS GUI and configure an **image** destination.
2. Confirm the CLI agrees:

   ```
   omaxerahs doctor --json
   ```

   `ok` must be true and `image.ready` must be true (an Image destination, or a File destination configured to route images, with `omaxerahs` 0.32.4 or newer).
3. Add and enable this plugin. Nothing is uploaded until you click the bar button or invoke IPC.

The plugin never runs `omaxerahs doctor --fix`.

## Explicit vs future automatic

v1 uploads only after:

- a left-click on the bar widget, or
- `omarchy-shell omaxerahs capture <mode>`

It does **not** watch the screenshot directory. Automatic directory observation is specified for a later version and stays off until that work ships. There is no `autoUploadEnabled` setting in v1.

## Recent screenshots

Right-click the bar icon. The panel lists the 3 newest images in your screenshot folders, newest first, whichever app took them. Each row shows the app (when a history records it), the time and whether it was uploaded.

- Left-click: copy the URL, or the file path if it was not uploaded.
- Right-click: Copy URL, Copy file path, Copy image, Open URL, Open image, Show in folder, Upload with XerahS (only when there is no URL).

Folders searched: `Pictures/Screenshots`, the XerahS and ShareX default `Screenshots` folders, and a custom screenshot folder set in either app. History is read from XerahS (`~/.local/state/xerahs`) and ShareX (`Documents/ShareX`, a portable install next to `sharex` on `PATH`, or `~/.local/opt/sharex-rust`). A file is listed only when its contents match its extension. Videos are not listed.

## Keybinds

The plugin never edits Hyprland bindings. Copy these into your bindings file yourself.

Dedicated shortcut (stock Print is unchanged):

```
o.bind("SUPER + SHIFT + PRINT", "Screenshot and upload", "omarchy-shell omaxerahs capture smart")
```

Replace Print:

```
-- PRINT is normally bound to omarchy-capture-screenshot.
hl.unbind("PRINT")
o.bind("PRINT", "Screenshot and upload", "omarchy-shell omaxerahs capture smart")
```

Restore stock Print:

```
hl.unbind("PRINT")
o.bind("PRINT", "Screenshot", "omarchy-capture-screenshot")
```

Other modes: `region`, `windows`, `fullscreen`.

```
omarchy-shell omaxerahs capture region
omarchy-shell omaxerahs captureDelayed smart
omarchy-shell omaxerahs cancel
omarchy-shell omaxerahs status
omarchy-shell omaxerahs retry
```

Bar: left-click captures with the widget's `captureMode` (default `smart`) and uploads. Right-click opens the panel. The panel has Capture, Capture (Ns), Cancel, and Retry (Retry only after a failed upload of a still-present file). Cancel closes the panel. Capture from the panel dismisses it first so the overlay cannot keep keyboard focus. Super+W does not close this overlay; use Cancel.

Canceling the region picker is silent: no notification, no clipboard change, no upload.

### Timed capture (panel only)

Omarchy's stock `omarchy-capture-screenshot` does not support a delay, and neither does `grim`. OmaXerahs implements its own countdown so you can put the window you want on top, walk back to the desk, and have the screenshot already uploaded.

- Configure the delay with the slider in the panel (0–60 seconds; 0 disables the feature).
- Press the **Capture (Ns)** button (or the **d** key in the panel) to start a countdown.
- The bar widget shows `in Ns` with a timer glyph during countdown.
- The panel stays open so you can abort; press **Cancel (Ns)**, the regular **Cancel** button, or the **q** key to cancel.
- When the countdown reaches 0 the panel dismisses and the regular capture/upload pipeline runs. The remaining state machine is identical to a normal Capture.

The countdown lives entirely in OmaXerahs; Omarchy has no built-in timer setting to read from.

## Privacy

This plugin captures a screenshot only on explicit user action through its bounded `capture-screenshot` helper (using XerahS's host-mode `omasnap` when available, otherwise `omarchy-capture-region` + `grim`), then launches `omaxerahs` to upload that PNG. It does not read XerahS credentials, does not implement providers, and does not put tokens in QML.

For the recent list, the `recent-screenshots` helper reads file names and times in the screenshot folders, only the custom screenshot folder setting from each app's `ApplicationConfig.json`, and the URLs of those 3 files from the XerahS and ShareX history databases (opened read-only). It reads this when the panel opens and after a capture or upload; it does not watch folders. A URL reaches the clipboard or browser only when you click.

Plugins run **unsandboxed** inside `omarchy-shell` with your user account. Marketplace listing is a schema/listing check, **not** a security review. Only add repos you are willing to run.

Local PNGs are never deleted, moved, or rewritten. The UI shows file names, not URLs. After an upload the URL is copied with `wl-copy` only on a successful `http://` or `https://` result, and only when `copyUrlToClipboard` is on.

## Test

```
./tests/model-test.sh
omarchy plugin validate .
```

Automated tests cover path validation and JSON fail-closed behaviour. They cannot exercise grim, Hyprland, or `wl-copy`. On an Omarchy box follow [TODO-OMARCHY-E2E.md](TODO-OMARCHY-E2E.md).

## Disable / remove

```
omarchy plugin disable io.github.sharex.omaxerahs
omarchy plugin remove io.github.sharex.omaxerahs
```

Removal deletes the plugin checkout under `~/.config/omarchy/plugins/io.github.sharex.omaxerahs/`. You may also delete `~/.local/state/omaxerahs/`. XerahS settings, secrets, and upload history stay in place.

## Settings

Bar-widget settings in `shell.json`:

| Key | Default | Meaning |
| --- | --- | --- |
| `copyUrlToClipboard` | `true` | `wl-copy` the URL after a successful upload |
| `notifyOnComplete` | `true` | Omarchy notification on success |
| `openUrlOnNotificationClick` | `false` | Only then is `--exec xdg-open <url>` added |
| `captureMode` | `smart` | `smart`, `region`, `windows`, or `fullscreen` |
| `captureDelaySeconds` | `3` | Seconds the panel waits before invoking grim (0 = off) |

v1 does not watch directories.
