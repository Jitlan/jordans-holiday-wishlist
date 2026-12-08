# Jordan's Holiday Wish List

A festive wish list that only opens with a secret code. Snow falls all day; after 5 pm (until 7 am) the sky turns to night and candles light up along the windowsill. A button in the corner previews the other mode.

## How the code works

The code is **not stored anywhere on the site**. Your list is encrypted (AES-256-GCM) with a key made from the code (PBKDF2-SHA256, 600,000 rounds). The site only contains the scrambled list in `wishlist.enc.js`. When someone types a code, their browser tries to decrypt the list; a wrong code just fails. Item names, links, prices and thumbnails are all inside the encrypted data.

Codes ignore capital letters and extra spaces, so `Candy Cane Lane` and `candy cane lane` both work.

Because anyone can download `wishlist.enc.js` and guess codes offline, pick something that isn't easy to guess: three or four random words is ideal (for example `velvet otter moonbeam`). A short PIN can be cracked.

## Edit your list

1. Copy the sample: `cp wishlist.example.json wishlist.json`
2. Edit `wishlist.json`. Each item:

   ```json
   {
     "name": "Chunky knit wool scarf",
     "price": "$38",
     "link": "https://www.example-store.com/the-scarf",
     "image": "private/scarf.jpg",
     "note": "Deep red or forest green.",
     "topPick": true
   }
   ```

   - `link`: where to buy it (must start with `https://`).
   - `image`: either a picture URL (right-click a product photo, "Copy image address") or a file in the `private/` folder. Local files get packed inside the encrypted list. Around 600 px wide is plenty.
   - `store` (optional): shown on the button. Defaults to the link's website.
   - `topPick` (optional): adds a "Top pick" badge and sorts it first.
   - `fit: "contain"` (optional): shows the whole photo on white instead of cropping it, good for product shots.
   - `message` at the top of the file is the greeting under the title.
3. Encrypt it (needs Node 18 or newer):

   ```bash
   node tools/encrypt.mjs
   ```

   It asks for the code twice and writes `wishlist.enc.js`. Run it again whenever you change the list or the code.
4. Commit and push `wishlist.enc.js`. `wishlist.json` and `private/` are git-ignored so your plain list never gets uploaded.

## Put it on GitHub Pages

1. Push this folder to a GitHub repository (for example `jordans-holiday-wishlist`).
2. In the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
3. After a minute it's live at `https://<your-username>.github.io/jordans-holiday-wishlist/`.

GitHub Pages is free for public repositories; a private repository needs a paid GitHub plan. A public repo is fine here: everything in it is either code or encrypted.

## Try it locally

Browsers only allow the decryption code on `https://` or `localhost`, so serve the folder rather than double-clicking the file:

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

The sample list in this repo uses the code `candy cane lane`. Replace it with your own before sharing.
