# Orqis browser connection

1. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
2. Enable **Developer mode**, choose **Load unpacked**, and select this folder.
3. In Orqis, open **Assistant → Connect browser** to generate a two-minute pairing code.
4. Open the extension, enter that code, and press **Connect**.

The extension connects only to the local engine. It works in your existing signed-in HTTP/HTTPS tabs.
Chrome/Edge shows its debugging indicator while a tab is controlled. Password fields, incognito tabs,
browser settings, other extensions, and protected pages are unavailable. Opening DevTools may detach
a tab; close it and ask Orqis to inspect the tab again. Use **Revoke connection** in Orqis to remove
the pairing. An installed Orqis app includes this folder under `resources/browser-extension`.
