# digitalxsh | دیجیتال ایکسش

A fully custom, responsive, **trilingual (فارسی / English / العربية)** static landing site for the
**digitalxsh** Telegram services: **Premium • Stars • Gram**.

> Slogan: **«گران نخرید، ارزان بخرید»** — *Don't buy expensive, buy cheap!*
> All purchases happen through the official bot **[@digitalxshagent](https://t.me/digitalxshagent)**.

---

## ✨ Features

- 🎨 **Fully custom UI/UX** — dark premium glassmorphism + gradient design, hand-built (no theme/template).
- 🌐 **3 languages** — Persian (default, RTL), English (LTR), Arabic (RTL) with one-click switch.
- 📱 **Responsive** — optimized for desktop, tablet and mobile.
- ✨ **Attractive animations** — canvas starfield, scroll reveals, tilt cards, marquee, counters, animated gradient orbs, animated CTA.
- ♿ **Accessible & light** — respects `prefers-reduced-motion`, no heavy frameworks, tiny footprint.
- ⚡ **No backend** — 100% static HTML/CSS/JS. No server = no Cloudflare **Error 521**.
- 🤖 **Bot-first checkout** — every CTA opens the Telegram bot; a QR code + copy-to-clipboard username are included.

---

## 📂 Project structure

```
.
├── index.html            # main single-page site
├── 404.html             # custom themed 404 page
├── robots.txt
├── sitemap.xml
├── install.sh           # local preview + deploy helper
└── assets/
    ├── css/style.css     # all styles (theming, responsive, animations)
    ├── js/config.js      # ⭐ EDIT HERE: bot username, prices, links
    ├── js/app.js         # i18n, animations, interactions
    └── img/
        ├── logo.svg
        └── favicon.svg
```

---

## 🛠️ Quick configuration (edit `assets/js/config.js`)

Everything you need to change lives in **`assets/js/config.js`** — no other file required:

```js
window.DX_CONFIG = {
  botUsername: "digitalxshagent",          // your bot handle (without @)
  botUrl: "https://t.me/digitalxshagent",  // bot deep link
  siteName: "digitalxsh",
  siteNameFa: "دیجیتال ایکسش",
  prices: {                               // shown on the service cards
    premium: "از ۴۹٬۰۰۰ تومان",
    stars:   "از ۹٬۰۰۰ تومان",
    gram:    "از ۱۹٬۰۰۰ تومان"
  },
  supportUrl: "https://t.me/digitalxshagent"
};
```

> 💡 The prices in `config.js` are **placeholders** — replace them with your real prices.
> Text for all three languages lives in `assets/js/app.js` (`const T = { fa, en, ar }`).

---

## 💻 Run locally

**Option A — `install.sh` (recommended):**

```bash
chmod +x install.sh
./install.sh serve          # starts a local preview at http://localhost:8080
```

**Option B — any static server:**

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

---

## 🖥️ Install on your own server (Cloudflare origin)

If you host the origin yourself and put **Cloudflare in front of it**, install the
static site on the server and keep the web server alive so the origin never goes
down (this is what prevents **Cloudflare Error 521**):

```bash
# on the server, inside the cloned repo:
sudo ./install.sh install
```

What it does:
- Copies the site to `/var/www/digitalxsh` (override with `INSTALL_DIR=...`).
- Uses **nginx** if installed (writes a vhost + reloads), otherwise starts a
  **systemd** static server on port `80` (override with `PORT=...`).
- `systemd Restart=always` keeps the origin up → no 521.
- Opens the firewall port when `ufw` is present.

After install, in Cloudflare point the **A record** for `digitalxsh.ir` to this
server's public IP and keep the proxy (orange cloud) **ON**.

> 💡 Prefer zero-origin? Use `./install.sh deploy` for Cloudflare Pages instead.

---

## ☁️ Deploy on Cloudflare Pages (no 521)

Because this is a **purely static site**, host it on **Cloudflare Pages** so the content is served
directly by Cloudflare's edge. There is then **no separate origin server**, which is exactly what
prevents **Cloudflare Error 521** (origin unreachable).

1. Push this repo to GitHub.
2. In Cloudflare → **Workers & Pages** → **Create** → **Pages** → connect the GitHub repo.
3. Build settings:
   - **Framework preset:** `None`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `/` (root) — or the folder you serve from.
4. Deploy. Cloudflare gives you a `*.pages.dev` URL.
5. *(Optional)* Add your custom domain and let Cloudflare **proxy** it — since Pages is already
   Cloudflare, there is no external origin to time out, so **Error 521 cannot occur**.

> 🔧 `./install.sh deploy` prints these steps and, if you have the
> [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install/) installed and
> authenticated, can run the deploy for you.

### Why not "GitHub Pages + Cloudflare proxy"?
GitHub Pages *is* an origin. If you put Cloudflare in front of it and GitHub Pages has an outage
(or your DNS/SSL mode is misconfigured), Cloudflare shows **521**. Hosting directly on Cloudflare
Pages removes that origin entirely.

---

## 🔍 SEO / canonical (one thing to change)

`index.html` currently uses a **placeholder domain** in its canonical + Open Graph tags:

```html
<link rel="canonical" href="https://digitalxsh.example.com/" />
<meta property="og:url" content="https://digitalxsh.example.com/" />
```

Replace `https://digitalxsh.example.com/` with your real domain, and update
`https://digitalxsh.example.com/sitemap.xml` inside `robots.txt` / `sitemap.xml` accordingly.

---

## 📜 License

Free to use and modify for the digitalxsh project.
