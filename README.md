# PEC.FM

A personal frequency for pecA. The public door is [GitHub](https://github.com/PaulECordeiro).

This is a static GitHub Pages site: no build step, no framework. Open `index.html` or serve the folder.

Tools live in `tools/`, including ScanQR, Gen QR, Funky QR, NetCalc, SAML, DIG, and NetRegistry. Games live in `apps/`, including Make 24, Countdown, and Plumber. The RK builder site lives in `rk/`. Add a new tool or game to the menus by listing it in `nav.js`.

## Local preview

```bash
python3 -m http.server 8080
```

Then visit [http://localhost:8080](http://localhost:8080).

## Play

- Move the pointer to bend the signal
- Click to send a ripple
- Type `funk` for disco mode
- Use the lab sliders, or keys `1`–`8` for the pads
- Press `M` to mute

## Customize

Edit the copy in `index.html`. Colors, type, and motion live in `styles.css`. The living background and toys live in `app.js`. Shared header, footer, and menus live in `chrome.css` and `nav.js`.
