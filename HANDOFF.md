# The In the Middle editor guide

This guide is for whoever runs the **In the Middle** website next. You don't need to know any code. Everything is done from the editor page:

**https://theed31.github.io/in-the-middle/editor.html**

The website is shown inside the newspaper's Google Site. When you publish something in the editor, it shows up there automatically, usually within a minute or two.

Stuck? See the **FAQ** and **Need help?** sections at the end of this guide.

---

## First-time setup (about 5 minutes)

You only do this once. The editor uses GitHub (where the website is stored) to know who's allowed to make changes.

### 1. Get a GitHub account

Sign up for free at [github.com/signup](https://github.com/signup). Your school email is fine.

### 2. Get added to the website

Send your GitHub username to whoever runs the site now (or to the newspaper's faculty advisor). They add you like this:

1. Open [the website's settings on GitHub](https://github.com/TheEd31/in-the-middle/settings/access).
2. Click **Add people**, type your username, and send the invite.

GitHub emails you an invitation. **Accept it.** If you skip this step, the editor will say your account can't edit the site.

### 3. Make your access token

The editor needs a "token" to save changes for you. It's like a password made only for this.

1. Go to [github.com/settings/tokens/new](https://github.com/settings/tokens/new). This is the **classic** token page.
2. In **Note**, type `In the Middle editor`.
3. For **Expiration**, pick **Custom** and choose the last day of the school year.
4. Under **Select scopes**, check only **public_repo**. Leave everything else unchecked.
5. Scroll down and click **Generate token**.
6. Copy the token (it starts with `ghp_`). GitHub only shows it once.

> Treat the token like a password. Don't share it, post it, or put it in a Google Doc. If it ever leaks, delete it on the same GitHub page and make a new one.

### 4. Sign in

Open the editor page, paste your token, and click **Sign in**. If you check "Keep me signed in", you won't have to paste it again on that computer. Don't check it on a shared computer.

---

## Publishing an article

1. Click **Articles**, then **+ New article**.
2. Fill in the **Headline**, **Section**, **Written by** (for example `Jane Doe ’31 and John Smith ’32`), and a one- or two-sentence **Summary**. The summary appears on the front page.
3. Make sure **Edition** is the edition the article belongs to.
4. Paste the article into the **Article** box. Copy it straight from the writer's Google Doc. Bold, italics, headings, bullet lists and links carry over.
5. Click **Preview** to see how it will look.
6. Click **Publish**. It's on the site in about a minute.

To fix a typo later, click the article in the list, change it, and click **Publish changes**.

**Top story:** check "Make this the top story" on one article per edition. It goes at the top of the front page in large type.

**Order:** use the ▲ ▼ arrows in the article list to change the order on the front page, then click **Save order**.

---

## Photos

- **Main photo:** in the article form, click **Upload a photo**. It appears at the top of the article and on the front page. Add a caption saying who took it.
- **Photos inside the article:** drag a photo into the article box, paste one, or click **Photo** in the toolbar. The photo lands where your cursor is, as a line like `![](images/2026-12-photo.jpg)`. To give it a caption, type the caption between the `[ ]` brackets.
- **Thumbnail (optional):** the small square photo used in the narrower spots on the front page. If you skip it, the main photo is used. **Upload a thumbnail** crops the photo to a square from the middle, so upload one yourself when the important part of the main photo is off to the side.
- **Front-page look:** leave it on **Automatic** and the front page mixes big photos, small thumbnails and headline-only stories by itself, so it never looks like a plain grid. Pick **Always a big photo**, **Always a small thumbnail** or **Headline only** to override that for one story.
- Photos are shrunk automatically, so you can upload them straight from a phone or camera.
- If a photo won't upload, save it as a JPG first. Some iPhone photos (HEIC) don't work in every browser.
- Only use photos the newspaper took or has permission to use, and give credit in the caption.

---

## Formatting cheat sheet

You can use the toolbar buttons, or type these yourself:

- `**bold**` makes **bold**
- `*italic*` makes *italic*
- `## Heading` on its own line makes a subheading
- `- item` on each line makes a bullet list
- `> quote` makes an indented quote
- `---` on its own line makes a divider
- `[link text](https://example.com)` makes a link

Leave a **blank line between paragraphs**.

---

## Starting a new edition

Each edition (Fall, Holiday, Winter, Spring…) has its own set of articles. Readers only see the **current** edition on the front page. Older editions move to the Archive page automatically.

1. Go to **Editions** and use **Start a new edition** to add it, for example `Winter 2027`. Readers can't see it yet.
2. Publish the new articles with that edition picked in the **Edition** box. You can take your time: they won't show on the front page yet.
3. When everything's ready, click **Put on front page** next to the new edition. The front page switches over, and last edition goes to the Archive.

**Page background (optional):** each edition can have a light photo and/or color behind its pages (for example, snowflakes for the Holiday edition). In **Editions**, click **Upload background photo** or pick a **Color**, choose **Very light** or **A bit stronger**, then click **Save editions**. It's always faded so articles stay easy to read. **Remove background** takes it off.

If the print version is a PDF, upload it to Google Drive, set sharing to **Anyone with the link can view**, and paste the link into that edition's **Print edition PDF** box. Then click **Save editions**.

---

## Updating the archive

The [Archive page](https://theed31.github.io/in-the-middle/archive.html) lists the current edition and every past one. When you put a new edition on the front page, the old one moves to the Archive automatically, so most of the time you don't need to do anything.

To tidy it up, open the **Archive** tab in the editor. When you're done, click **Save archive**.

- **Change the intro** at the top of the Archive page. Leave it empty to use the standard sentence.
- **Add a print PDF to an old edition:** paste the Google Drive link into its **Print edition PDF** box. Set the file's sharing to **Anyone with the link can view** first.
- **Fix an edition's description** in its **Description** box.
- **Change the order** with the ▲ ▼ arrows. Newest goes at the top. The edition on the front page always stays first.
- **Hide an edition** by unticking **Show**. It stays saved, and its articles still work if someone has the link. Tick it again to bring it back.
- **Add an edition from before this website** (like a 2024 print PDF): use **Add an older print edition** at the bottom. It's added to the end of the list. Move it with the arrows if needed.
- **Remove an edition** that has no web articles with **Remove**. If an edition has articles, click its article count to go to them, and delete or move them first.
- **Links to older material** appear at the bottom of the Archive page, for example the old website's articles or a Google Drive folder of scanned issues. Give each one some text and a link.

To fix an article in an old edition, go to **Articles**, pick that edition in the box at the top of the list, and edit it like any other article.

---

## Each fall: update the staff

Go to **Staff & sections**:

- Update the **staff list** (advisors, Editor-in-Chief, and so on).
- Update the **Join the staff** message and the contact email.
- Click **Save staff & sections**.

---

## End-of-year handoff checklist

Before the current editors leave, do this so next year's team isn't locked out:

1. Have next year's editors do **First-time setup** above, and add each of them on [the access page](https://github.com/TheEd31/in-the-middle/settings/access).
2. Sit with them while they publish one test article, then delete it.
3. Remove editors who are leaving from the access page.
4. Make sure the faculty advisor can also reach the GitHub account that owns the site. If that student graduates and disappears, nobody can add new editors. Moving the site to a school or club GitHub account (for example the EA Coding Club) is the safest long-term fix.

---

## Troubleshooting

- **"That token didn't work"**: you may have copied only part of it, or it expired. Make a new one (step 3) and sign in again.
- **"That account can't edit the site yet"**: you haven't been added, or you haven't accepted the email invitation yet.
- **I published but the site didn't change**: wait two minutes and refresh. The Google Site can take a little longer than the direct link.
- **Someone else was editing at the same time**: that's fine. The editor saves only your article, so you won't erase each other's work. Don't edit the *same* article at the same time, though.
- **I deleted something by mistake**: everything is saved in GitHub's history. Ask someone comfortable with GitHub to restore it from the history of `content/articles.json`.

---

## FAQ

**Can writers publish their own articles?**
Only people added on the access page can use the editor. Usually writers send their Google Doc to an editor, who pastes it in. That way an editor checks every story before it goes up.

**How do I fix a typo in an article that's already up?**
Open it in **Articles**, fix it, and click **Publish** again. The site updates in a minute or two.

**Can I get an article ready without it showing up yet?**
Yes. Start the next edition in **Editions** and put the article in that edition. Readers won't see it on the front page or in the Archive until you click **Put on front page**.

**A photo looks cropped on the front page. Why?**
The front page crops photos to fit each spot. Upload a **Thumbnail** that's cropped how you like, or set **Front-page look** to **Headline only**. The full photo always shows on the article's own page.

**How do I make a story the big one at the top?**
Tick **Make this the top story on the front page** in the article. Only one story can be the top story, so ticking it on one story unticks it on the others.

**How do I add or rename a section, like “Opinion”?**
Go to **Staff & sections**, change the **Sections** list, and click **Save staff & sections**.

**Can I use the editor on a phone or Chromebook?**
It works in any up-to-date browser, including Chrome, Safari and Edge. A laptop is easier for long articles.

**My token stopped working.**
Tokens expire on the date you picked when you made them. Make a new one (setup step 3) and sign in again.

**Can I share my token with another editor?**
No. A token works like a password for the website. Each editor makes their own. If yours gets out, delete it at [github.com/settings/tokens](https://github.com/settings/tokens) and make a new one.

**Does the website cost anything?**
No. It's hosted free by GitHub Pages.

**Where are the articles from before this website?**
In the old article archive, linked at the bottom of the Archive page.

**The Google Site looks wrong, but the direct link is fine.**
The Google Site is edited separately in Google Sites. It shows this website inside it, so nothing in the editor changes the Google Site itself.

---

## Need help?

If something's broken or this guide doesn't answer your question, email Victor Tsai ’30, who built the site:

- School: [tsaiv30@episcopalacademy.org](mailto:tsaiv30@episcopalacademy.org)
- Personal (works after graduation): [victortsai2030@gmail.com](mailto:victortsai2030@gmail.com)

Say what you were trying to do and what happened. A screenshot helps.

---

## For whoever maintains the code

- `content/site.json` holds the edition list, the current edition, sections, staff, the join box, and the Archive page's `archiveIntro` and `archiveLinks`. An edition with `"hidden": true` is left off the Archive.
- `content/articles.json` holds every article. Article text is in Markdown.
- `images/` holds uploaded photos.
- `home-page.html`, `article.html` and `archive.html` are empty shells. `assets/site.js` fills them in from the two JSON files, and `assets/style.css` styles them.
- Front-page layout: `renderHome` in `site.js` fills the side columns with the next stories, then `sectionBody` picks a different arrangement for each section (`lay-two`, `lay-split`, `lay-wide`…) based on how many stories it has and whether they have photos. Article fields `thumbnail` and `look` (`auto`/`big`/`thumb`/`text`) and an edition's `background` (`image`, `color`, `strength`) feed into it.
- `editor.html` and `assets/editor.js` are the editor. It saves through the GitHub API using the editor's own token, so there's no server or password database to maintain.
- The Google Site embeds `home-page.html`. Old article links (like `boston-trip.html`) forward to `article.html?a=boston-trip`.
- If the repository moves to another account, update `"repo"` in `content/site.json`, re-enable GitHub Pages there, and update the Google Site embed and the links in this guide.
