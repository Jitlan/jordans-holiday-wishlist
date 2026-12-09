# Jordan's Holiday Wish List

A festive wish list that only opens with a secret code. Snow falls all day; after 5 pm (until 7 am) the sky turns to night and candles light up along the windowsill. A button in the corner previews the other mode.

## How the code works

The code is **not stored anywhere on the site**. Your list is encrypted (AES-256-GCM) with a key made from the code (PBKDF2-SHA256, 600,000 rounds). The site only contains the scrambled list in `wishlist.enc.js`. When someone types a code, their browser tries to decrypt the list; a wrong code just fails. Item names, links, prices and thumbnails are all inside the encrypted data.

There are **two codes**, and both open the same list:

- **Your own code** shows the list without claim buttons or "claimed" markers, so your gifts stay a surprise.
- **The guest code** is for family and friends. It shows a **Claim this gift** button on each item.

Codes ignore capital letters and extra spaces, so `Snowy Blue Sky` and `snowy blue sky` both work. Technically, the list is encrypted once with a random key, and that key is locked separately under each code.

Because anyone can download `wishlist.enc.js` and guess codes offline, pick something that isn't easy to guess: three or four random words is ideal (for example `velvet otter moonbeam`). A short PIN can be cracked.

## Remember me

The lock screen has a **Remember me on this device** box, ticked by default. When it's ticked, the browser keeps the unlock key the code produces (never the code itself, and the key can't be turned back into the code), so the list opens straight away on the next visit. **Lock and forget this device** at the bottom of the list removes it. Leave the box unticked on shared computers.

Re-encrypting the list keeps remembered devices signed in, because `tools/encrypt.mjs` reuses the current salt. Changing a code signs out the devices that used it. To sign out every device, run `node tools/encrypt.mjs --sign-everyone-out`.

## Claiming gifts

Guests tap **Claim this gift** so nobody else buys it. Everyone with the guest code then sees it as "Already claimed", moved to the end of the list, and only the person who claimed it can undo it (from the same browser). Items marked `"repeat": true` are fine to receive more than once: they show a "Repeat gift" label and can't be claimed.

Claims are shared through a free [Supabase](https://supabase.com) database. Until you set it up, the site runs in demo mode, where claims are saved only in each visitor's own browser.

### Set up Supabase (about 5 minutes)

1. Create a free account at supabase.com and click **New project** (any name, any region; save the database password somewhere, though you won't need it here).
2. Open **SQL Editor**, click **New query**, paste the whole of `supabase/setup.sql`, and click **Run**.
3. Open **Project Settings → API Keys** (or **Data API**). Copy the **Project URL** (like `https://abcd1234.supabase.co`) and the **publishable** key (older projects call it the `anon` `public` key). Never use the `secret` / `service_role` key.
4. Put both into `wishlist.json`:

   ```json
   "claims": {
     "supabaseUrl": "https://abcd1234.supabase.co",
     "supabaseKey": "sb_publishable_..."
   }
   ```
5. Run `node tools/encrypt.mjs` again and push `wishlist.enc.js`.

Good to know:

- The database stores only a random id per claimed gift. Item names, links and your codes never go there, and the Supabase settings are only inside the guest copy of the encrypted data.
- Free Supabase projects pause after a week with no visits. Opening the list counts as a visit; if it ever pauses, click **Restore** in the Supabase dashboard.
- To clear all claims (say, next year), open **Table Editor → wishlist_claims** and delete the rows.
- A claim is tied to the item's link. If you change an item's link, its claim resets; to keep it, add an `"id"` to the item before changing the link.

## Sharing

After unlocking, the gold **Share the list** button opens a ready-to-send message with the link and, at the end, the **guest** code (even when you unlocked with your own code):

> I made a holiday wish list! Take a peek if you're looking for gift ideas. You can claim a gift there so nobody buys the same thing twice:
> https://your-username.github.io/jordans-holiday-wishlist/
>
> It's locked, so you'll need the secret code: snowy blue sky

You can edit the message, then **Copy message**, **Copy link only**, or on phones **Send with…** to open the share sheet (Messages, WhatsApp, email…). The guest code travels inside the encrypted data that only your code opens; when a guest shares, the message uses the code they typed. It is never stored on the site in readable form, and the page forgets it when the list is locked again.

## Link preview image

When the link is pasted into iMessage, Slack, Facebook and similar apps, it shows `og-image.png`: a blue gift box with a yellow bow, in the snow. Those apps need the full web address of the image, so after you know your GitHub Pages address, run once:

```bash
node tools/set-url.mjs https://your-username.github.io/jordans-holiday-wishlist/
```

and commit `index.html`. That also makes the Share button always send that address. To change the picture, edit `tools/og-image.html` and run `node tools/render-og.cjs` (needs Playwright).

## Edit your list

1. Copy the sample: `cp wishlist.example.json wishlist.json`
2. Edit `wishlist.json`. Each item:

   ```json
   {
     "name": "Chunky knit wool scarf",
     "price": "$38",
     "link": "https://www.example-store.com/the-scarf",
     "image": "private/scarf.jpg",
     "note": "Navy or mustard yellow.",
     "topPick": true
   }
   ```

   - `link`: where to buy it (must start with `https://`).
   - `image`: either a picture URL (right-click a product photo, "Copy image address") or a file in the `private/` folder. Local files get packed inside the encrypted list. Around 600 px wide is plenty.
   - `store` (optional): shown on the button. Defaults to the link's website.
   - `topPick` (optional): adds a "Top pick" badge and sorts it first.
   - `repeat` (optional): `true` for gifts that are welcome more than once. They get no claim button.
   - `fit: "contain"` (optional): shows the whole photo on white instead of cropping it, good for product shots.
   - `message` at the top of the file is the greeting under the title.
3. Encrypt it (needs Node 18 or newer):

   ```bash
   node tools/encrypt.mjs
   ```

   It asks for your own code and the guest code (each twice) and writes `wishlist.enc.js`. Run it again whenever you change the list or the code.
4. Commit and push `wishlist.enc.js`. `wishlist.json` and `private/` are git-ignored so your plain list never gets uploaded.

## Put it on GitHub Pages

1. Push this folder to a GitHub repository (for example `jordans-holiday-wishlist`).
2. In the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
3. After a minute it's live at `https://<your-username>.github.io/jordans-holiday-wishlist/`.
4. Run `node tools/set-url.mjs` with that address (see Link preview image) and push again.

GitHub Pages is free for public repositories; a private repository needs a paid GitHub plan. A public repo is fine here: everything in it is either code or encrypted.

## Try it locally

Browsers only allow the decryption code on `https://` or `localhost`, so serve the folder rather than double-clicking the file:

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

`wishlist.example.json` is a sample list; encrypt it with any test codes to try the site locally.
