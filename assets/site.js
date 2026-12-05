/* In the Middle — shared code for the reader pages.
 *
 * Every page reads two files:
 *   content/site.json      edition name, sections, staff, past editions
 *   content/articles.json  every article, with its text written in Markdown
 *
 * Editors change those files with editor.html, so nobody needs to touch this code
 * to publish an edition. See HANDOFF.md.
 */
(function () {
  "use strict";

  // ---------- Small helpers ----------

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(u) {
    u = String(u || "").trim();
    if (/^\s*(javascript|data|vbscript):/i.test(u)) return "#";
    return u;
  }

  function $(sel, root) { return (root || document).querySelector(sel); }

  // Inside the Google Site the page runs in a small frame, so articles open in a new tab there.
  var EMBEDDED = (function () { try { return window.self !== window.top; } catch (e) { return true; } })();
  function linkTarget() { return EMBEDDED ? ' target="_blank" rel="noopener"' : ""; }

  function articleUrl(a) { return "article.html?a=" + encodeURIComponent(a.slug); }

  function sortArticles(list) {
    return list.slice().sort(function (a, b) {
      var oa = a.order == null ? 9999 : a.order, ob = b.order == null ? 9999 : b.order;
      if (oa !== ob) return oa - ob;
      return String(b.date || "").localeCompare(String(a.date || ""));
    });
  }

  function formatDate(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T12:00:00");
    if (isNaN(d)) return "";
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  }

  // ---------- Markdown (a small, safe subset) ----------
  //   ## Heading      ### Smaller heading      ---  divider
  //   **bold**  *italic*  [link text](https://...)
  //   - bullet list   1. numbered list   > quote
  //   ![caption](images/photo.jpg)   (on its own line, becomes a captioned photo)

  function inline(text) {
    var links = [];
    // Code spans and links are set aside first so * and _ inside them aren't read as formatting.
    var s = esc(text).replace(/`([^`\n]+)`/g, function (m, code) {
      links.push("<code>" + code + "</code>");
      return "\u0000" + (links.length - 1) + "\u0000";
    }).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, url) {
      var href = safeUrl(url.replace(/&amp;/g, "&"));
      var ext = /^https?:/i.test(href) ? ' target="_blank" rel="noopener"' : "";
      links.push('<a href="' + esc(href) + '"' + ext + ">" + label + "</a>");
      return "\u0000" + (links.length - 1) + "\u0000";
    });
    s = s.replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^\w*])\*(?=\S)([\s\S]*?\S)\*(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/\u0000(\d+)\u0000/g, function (m, i) { return links[+i]; });
    return s.replace(/\n/g, "<br>");
  }

  function markdown(src) {
    var lines = String(src || "").replace(/\r\n?/g, "\n").split("\n");
    var out = [], para = [], list = null, quote = [];

    function flushPara() {
      if (para.length) out.push("<p>" + inline(para.join("\n")) + "</p>");
      para = [];
    }
    function flushList() {
      if (list) out.push("<" + list.tag + ">" + list.items.map(function (i) { return "<li>" + inline(i) + "</li>"; }).join("") + "</" + list.tag + ">");
      list = null;
    }
    function flushQuote() {
      if (quote.length) out.push("<blockquote>" + markdown(quote.join("\n")) + "</blockquote>");
      quote = [];
    }
    function flushAll() { flushPara(); flushList(); flushQuote(); }

    lines.forEach(function (line) {
      var t = line.trim(), m;
      if (!t) { flushAll(); return; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flushAll(); out.push("<hr>"); return; }
      if ((m = t.match(/^(#{1,3})\s+(.+)$/))) {
        flushAll();
        var tag = m[1].length === 3 ? "h3" : "h2";
        out.push("<" + tag + ">" + inline(m[2]) + "</" + tag + ">");
        return;
      }
      if ((m = t.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/))) {
        flushAll();
        out.push('<figure><img src="' + esc(safeUrl(m[2])) + '" alt="' + esc(m[1]) + '" loading="lazy">' +
          (m[1] ? "<figcaption>" + inline(m[1]) + "</figcaption>" : "") + "</figure>");
        return;
      }
      if ((m = t.match(/^>\s?(.*)$/))) { flushPara(); flushList(); quote.push(m[1]); return; }
      if ((m = t.match(/^[-*•]\s+(.+)$/)) || (m = t.match(/^\d+[.)]\s+(.+)$/))) {
        flushPara(); flushQuote();
        var want = /^\d/.test(t) ? "ol" : "ul";
        if (list && list.tag !== want) flushList();
        if (!list) list = { tag: want, items: [] };
        list.items.push(m[1]);
        return;
      }
      flushList(); flushQuote();
      para.push(t);
    });
    flushAll();
    return out.join("\n");
  }

  // ---------- Loading content ----------

  function fetchJson(path) {
    // GitHub Pages caches files for ~10 minutes; a changing query string gets the newest copy.
    var bust = Math.floor(Date.now() / 60000);
    return fetch(path + "?v=" + bust, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("Could not load " + path + " (" + r.status + ")");
      return r.json();
    });
  }

  function loadContent() {
    return Promise.all([fetchJson("content/site.json"), fetchJson("content/articles.json")]).then(function (res) {
      return { site: res[0], articles: res[1].articles || [] };
    });
  }

  // Editions are listed newest first. Ones above the current edition are still being written,
  // so readers only see the current edition and the ones after it.
  function publishedEditions(site) {
    var list = site.editions || [];
    var i = list.map(function (e) { return e.name; }).indexOf(site.currentEdition);
    var out = i > 0 ? list.slice(i) : list;
    // Editors can hide an old edition from the Archive (the current one always shows).
    return out.filter(function (e) { return !e.hidden || e.name === site.currentEdition; });
  }

  // Links at the bottom of the Archive page. Older sites only had "oldArticlesUrl".
  function archiveLinks(site) {
    if (Array.isArray(site.archiveLinks)) return site.archiveLinks.filter(function (l) { return l && l.url; });
    return site.oldArticlesUrl ? [{ label: "Web articles from 2025 (the old site)", url: site.oldArticlesUrl }] : [];
  }

  function sectionName(site, id) {
    var s = (site.sections || []).filter(function (x) { return x.id === id; })[0];
    return s ? s.name : "";
  }

  function mastheadTitle(name) {
    // "In the Middle" → "In <em>the</em> Middle" for the masthead's italic accent
    return esc(name).replace(/\bthe\b/, "<em>the</em>");
  }

  function figure(a, cls) {
    if (!a.image) return "";
    return '<figure class="' + (cls || "") + '"><img src="' + esc(safeUrl(a.image)) + '" alt="' + esc(a.imageCaption || "") + '" loading="lazy"></figure>';
  }

  // First real paragraph of an article as plain text, for the lead story when it has no photo.
  function excerpt(body, max) {
    var paras = String(body || "").split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(function (p) {
      return p && !/^(#|>|-{3,}|!\[|[-*]\s)/.test(p) && !/^\*[^*][\s\S]*\*$/.test(p) && p.length > 80;
    });
    var text = (paras[0] || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_]/g, "").replace(/\s+/g, " ");
    if (text.length <= max) return text;
    return text.slice(0, text.lastIndexOf(" ", max)) + "…";
  }

  function byline(a, withEdition) {
    var parts = [];
    if (a.authors) parts.push("By <strong>" + esc(a.authors) + "</strong>");
    if (withEdition && a.edition) parts.push(esc(a.edition) + " Edition");
    return parts.join(" &middot; ");
  }

  function footer(site) {
    return '<footer class="site-footer"><div class="wrap">' +
      "<span>&copy; " + new Date().getFullYear() + " " + esc(site.name) + " &middot; " + esc(site.tagline) + "</span>" +
      '<span><a href="archive.html"' + linkTarget() + '>Past editions</a> &middot; <a href="editor.html" target="_blank" rel="noopener">Editor sign-in</a></span>' +
      "</div></footer>";
  }

  // ---------- Edition background ----------

  // Each edition can have a light background (a photo, a color, or both), set in the editor.
  function applyBackground(site, editionName) {
    var e = (site.editions || []).filter(function (x) { return x.name === editionName; })[0];
    var bg = e && e.background;
    if (!bg || (!bg.image && !bg.color)) return;
    var b = document.body;
    b.classList.add("has-edition-bg");
    b.setAttribute("data-bg-strength", bg.strength === "medium" ? "medium" : "light");
    if (/^#[0-9a-f]{3,8}$/i.test(bg.color || "")) b.style.setProperty("--edition-tint", bg.color);
    if (bg.image) {
      b.classList.add("has-bg-image");
      // A url() inside a CSS variable resolves against style.css's folder, so make it a full address first.
      var full = new URL(safeUrl(bg.image), location.href).href;
      b.style.setProperty("--edition-image", 'url("' + full.replace(/["\\\n]/g, "") + '")');
    }
  }

  // ---------- Story blocks (front page) ----------
  // Four looks, like a newspaper front page:
  //   feature  photo on top          wide  photo beside the text
  //   thumb    small square photo    text  headline and summary only
  // Editors can force a look per article ("look" in articles.json); otherwise the layout picks.

  function hasPhoto(a) { return !!(a.image || a.thumbnail) && a.look !== "text"; }

  function kindFor(a, preferred) {
    if (!hasPhoto(a)) return "text";
    if (a.look === "thumb") return "thumb";
    if (a.look === "big") return preferred === "wide" ? "wide" : "feature";
    return preferred;
  }

  // Small spots use the thumbnail if there is one; big spots use the main photo.
  function photoFor(a, kind) {
    return kind === "thumb" ? (a.thumbnail || a.image || "") : (a.image || a.thumbnail || "");
  }

  function story(site, a, preferred, opts) {
    opts = opts || {};
    var kind = kindFor(a, preferred), t = linkTarget(), href = articleUrl(a);
    var src = kind === "text" ? "" : photoFor(a, kind);
    var photo = src ? '<a class="story-photo" href="' + href + '"' + t + ' tabindex="-1" aria-hidden="true"><img src="' +
      esc(safeUrl(src)) + '" alt="" loading="lazy"></a>' : "";
    var text = '<div class="story-text">' +
      (opts.kicker ? '<span class="kicker">' + esc(sectionName(site, a.section)) + "</span>" : "") +
      '<a class="headline-link" href="' + href + '"' + t + "><h3>" + esc(a.title) + "</h3></a>" +
      (a.summary ? "<p>" + esc(a.summary) + "</p>" : "") +
      '<div class="byline">' + byline(a) + "</div></div>";
    return '<article class="story story--' + kind + '">' + (kind === "thumb" ? text + photo : photo + text) + "</article>";
  }

  // Sections take turns between layouts, and a story with a photo leads its section,
  // so the page doesn't look like one long grid.
  function sectionBody(site, items, idx) {
    var i = -1;
    items.forEach(function (a, k) { if (i === -1 && hasPhoto(a) && a.look !== "thumb") i = k; });
    if (i > 0) items = [items[i]].concat(items.slice(0, i), items.slice(i + 1));
    var first = items[0], rest = items.slice(1);
    var all = function (list, kind) { return list.map(function (a) { return story(site, a, kind); }).join(""); };

    if (items.length === 1) return '<div class="lay lay-one">' + story(site, first, "wide") + "</div>";
    if (items.length === 2) return '<div class="lay lay-two">' + story(site, first, "feature") + story(site, rest[0], "thumb") + "</div>";
    if (idx % 2 === 0) {
      var side = rest.slice(0, 4), more = rest.slice(4);
      return '<div class="lay lay-split"><div class="lay-main">' + story(site, first, "feature") + '</div><div class="lay-side">' +
        all(side, "thumb") + "</div></div>" + (more.length ? '<div class="lay lay-grid">' + all(more, "thumb") + "</div>" : "");
    }
    return '<div class="lay lay-wide">' + story(site, first, "wide") + '</div><div class="lay lay-grid">' +
      rest.map(function (a, k) { return story(site, a, k % 3 === 1 ? "feature" : "thumb"); }).join("") + "</div>";
  }

  // ---------- Front page ----------

  function renderHome(root, data) {
    var site = data.site;
    var current = sortArticles(data.articles.filter(function (a) { return a.edition === site.currentEdition; }));
    var lead = current.filter(function (a) { return a.featured; })[0] || current[0];
    var rest = current.filter(function (a) { return a !== lead; });
    var t = linkTarget();
    applyBackground(site, site.currentEdition);

    // Previews beside the lead story. Big editions get more; small ones keep enough stories
    // for the sections below.
    var pool = rest.slice(), n = pool.length;
    var counts = n >= 9 ? [2, 3] : n >= 4 ? [1, 2] : n >= 2 ? [1, 1] : [n, 0];
    var left = pool.splice(0, counts[0]), right = pool.splice(0, counts[1]);
    var onTop = [lead].concat(left, right);

    var html = "";
    html += '<div class="wrap">';
    html += '<div class="topline"><span>Episcopal Academy &middot; Middle School</span><span>' + esc(site.currentEdition) + " Edition</span></div>";
    html += '<header class="masthead"><h1>' + mastheadTitle(site.name) + "</h1><p>" + esc(site.tagline) + "</p></header>";
    html += '<div class="double-rule"></div>';
    html += '<nav class="section-nav" aria-label="Sections">' +
      (site.sections || []).map(function (s) { return '<a href="#' + esc(s.id) + '">' + esc(s.name) + "</a>"; }).join("") +
      '<a href="archive.html"' + t + ">Archive</a></nav>";

    html += '<main class="front">';

    if (!lead) {
      html += '<p class="status-msg">The ' + esc(site.currentEdition) + " edition is on its way. Check back soon!</p>";
    } else {
      var leadPhoto = lead.look === "text" ? "" : (lead.image || lead.thumbnail || "");
      html += '<div class="top' + (!left.length ? " solo" : !right.length ? " no-right" : "") + '">';
      html += '<article class="lead"><a class="headline-link" href="' + articleUrl(lead) + '"' + t + ">" +
        (leadPhoto ? '<figure><img src="' + esc(safeUrl(leadPhoto)) + '" alt="' + esc(lead.imageCaption || "") + '"></figure>' : "") +
        '<span class="kicker">' + esc(sectionName(site, lead.section) || "Top Story") + "</span>" +
        "<h2>" + esc(lead.title) + "</h2></a>" +
        (lead.summary ? '<p class="deck">' + esc(lead.summary) + "</p>" : "") +
        '<div class="byline">' + byline(lead) + "</div>" +
        (!leadPhoto && excerpt(lead.body, 420) ? '<p class="lead-excerpt">' + esc(excerpt(lead.body, 420)) + "</p>" : "") +
        '<a class="btn" href="' + articleUrl(lead) + '"' + t + ">Read the story &rarr;</a></article>";
      if (left.length) {
        html += '<aside class="top-left" aria-label="More top stories">' +
          left.map(function (a, k) { return story(site, a, k === 0 ? "feature" : "text", { kicker: true }); }).join("") + "</aside>";
      }
      if (right.length) {
        html += '<aside class="top-right" aria-label="More headlines"><h2 class="col-label">More headlines</h2>' +
          right.map(function (a) { return story(site, a, "thumb"); }).join("") + "</aside>";
      }
      html += "</div>";
    }

    var sectionIdx = 0;
    (site.sections || []).forEach(function (s) {
      var items = rest.filter(function (a) { return a.section === s.id && onTop.indexOf(a) === -1; });
      var above = current.filter(function (a) { return a.section === s.id && onTop.indexOf(a) !== -1; });
      html += '<section class="section-block" id="' + esc(s.id) + '"><div class="section-head"><h2>' + esc(s.name) + "</h2>" +
        (s.description ? "<p>" + esc(s.description) + "</p>" : "") + "</div>";
      if (items.length) {
        html += sectionBody(site, items, sectionIdx++);
      } else if (above.length) {
        // Its stories are all in the top area, so list them here too and the section link still leads somewhere.
        html += '<ul class="also">' + above.map(function (a) {
          return '<li><a href="' + articleUrl(a) + '"' + t + ">" + esc(a.title) + "</a></li>";
        }).join("") + "</ul>";
      } else {
        html += '<p class="empty-section">No ' + esc(s.name) + ' stories this edition. Want to write one? <a href="#join">Join the staff</a>.</p>';
      }
      html += "</section>";
    });

    // Articles whose section was deleted still show up, so nothing silently disappears.
    var known = (site.sections || []).map(function (s) { return s.id; });
    var orphans = rest.filter(function (a) { return known.indexOf(a.section) === -1 && onTop.indexOf(a) === -1; });
    if (orphans.length) {
      html += '<section class="section-block"><div class="section-head"><h2>More Stories</h2></div>' + sectionBody(site, orphans, sectionIdx) + "</section>";
    }

    var join = site.join || {};
    var past = publishedEditions(site).filter(function (e) { return e.name !== site.currentEdition; });
    html += '<div class="band">';
    html += '<section class="join-box" id="join"><h2>Join the staff!</h2><p>' + esc(join.text) + "</p>";
    if ((site.staff || []).length) {
      html += "<dl>" + site.staff.map(function (p) { return "<dt>" + esc(p.role) + "</dt><dd>" + esc(p.name) + "</dd>"; }).join("") + "</dl>";
    }
    if (join.contactEmail) {
      html += '<a class="btn" href="mailto:' + esc(join.contactEmail) + '">Email ' + esc(join.contactName || join.contactEmail) + "</a>";
    }
    html += "</section>";
    html += '<section class="past-box"><h2>Past editions</h2><ul>' +
      past.slice(0, 4).map(function (e) {
        return "<li><span>" + esc(e.name) + '</span><a href="archive.html#' + encodeURIComponent(e.name) + '"' + t + ">Open &rarr;</a></li>";
      }).join("") +
      '</ul><a class="btn ghost" href="archive.html"' + t + ">Browse the archive</a></section>";
    html += "</div>";

    html += "</main></div>" + footer(site);
    root.innerHTML = html;
    document.title = site.name + " | " + site.tagline;
  }

  // ---------- Article page ----------

  function renderArticle(root, data) {
    var site = data.site;
    var slug = new URLSearchParams(location.search).get("a") || "";
    var a = data.articles.filter(function (x) { return x.slug === slug; })[0];

    var top = '<div class="wrap"><div class="article-top"><a class="mini-mast" href="home-page.html">' + mastheadTitle(site.name) + "</a>" +
      '<a class="back" href="home-page.html">&larr; Front page</a></div>';

    if (!a) {
      root.innerHTML = top + '<p class="status-msg">We couldn’t find that article. It may have moved. <a href="home-page.html">Go to the front page</a>.</p></div>' + footer(site);
      document.title = "Article not found | " + site.name;
      return;
    }

    applyBackground(site, a.edition);
    var html = top;
    html += '<article class="article"><header><span class="kicker">' + esc(sectionName(site, a.section) || a.edition) + "</span>" +
      "<h1>" + esc(a.title) + "</h1>" +
      (a.summary ? '<p class="deck">' + esc(a.summary) + "</p>" : "") +
      '<div class="byline">' + byline(a, true) + (a.date ? " &middot; " + esc(formatDate(a.date)) : "") + "</div></header>";
    if (a.image) {
      html += '<figure class="hero"><img src="' + esc(safeUrl(a.image)) + '" alt="' + esc(a.imageCaption || "") + '">' +
        (a.imageCaption ? "<figcaption>" + esc(a.imageCaption) + "</figcaption>" : "") + "</figure>";
    }
    html += '<div class="prose">' + markdown(a.body) + "</div></article>";

    var more = sortArticles(data.articles.filter(function (x) { return x.edition === a.edition && x.slug !== a.slug; })).slice(0, 3);
    if (more.length) {
      html += '<section class="more"><div class="section-head"><h2>More from the ' + esc(a.edition) + " edition</h2></div>" +
        '<div class="card-grid">' + more.map(function (m) {
          return '<article class="card"><a class="headline-link" href="' + articleUrl(m) + '">' + "<h3>" + esc(m.title) + "</h3></a>" +
            (m.summary ? "<p>" + esc(m.summary) + "</p>" : "") + '<div class="byline">' + byline(m) + "</div></article>";
        }).join("") + "</div></section>";
    }
    html += "</div>" + footer(site);
    root.innerHTML = html;
    document.title = a.title + " | " + site.name;
  }

  // ---------- Archive page ----------

  function renderArchive(root, data) {
    var site = data.site;
    var html = '<div class="wrap"><div class="article-top"><a class="mini-mast" href="home-page.html">' + mastheadTitle(site.name) + "</a>" +
      '<a class="back" href="home-page.html">&larr; Front page</a></div>';
    html += '<header class="page-head"><h1>The Archive</h1><p>' + (site.archiveIntro ? esc(site.archiveIntro) : "Every edition of " + esc(site.name) +
      ". Read past stories online, or open the print edition as it was handed out.") + "</p></header>";

    html += '<ul class="edition-list">' + publishedEditions(site).map(function (e) {
      var stories = sortArticles(data.articles.filter(function (a) { return a.edition === e.name; }));
      var isCurrent = e.name === site.currentEdition;
      var row = '<li class="edition" id="' + esc(e.name) + '"><div><h2>' + esc(e.name) + (isCurrent ? '<span class="badge">Current</span>' : "") + "</h2>" +
        (e.description ? "<p>" + esc(e.description) + "</p>" : "") + "</div>";
      row += '<div class="actions">';
      if (stories.length) row += '<button class="btn ghost" type="button" data-toggle="' + esc(e.name) + '">' + stories.length + " stories</button>";
      if (e.pdf) row += '<button class="btn" type="button" data-pdf="' + esc(safeUrl(e.pdf)) + '" data-title="' + esc(e.name) + '">Print edition</button>';
      row += "</div>";
      if (stories.length) {
        row += '<div class="card-grid" hidden data-stories="' + esc(e.name) + '" style="grid-column:1/-1;margin-top:8px">' + stories.map(function (a) {
          return '<article class="card"><a class="headline-link" href="' + articleUrl(a) + '"><h3>' + esc(a.title) + "</h3></a>" +
            (a.summary ? "<p>" + esc(a.summary) + "</p>" : "") + '<div class="byline">' + byline(a) + "</div></article>";
        }).join("") + "</div>";
      }
      return row + "</li>";
    }).join("") + "</ul>";

    var links = archiveLinks(site);
    if (links.length) {
      html += '<section class="archive-links"><h2>Even older</h2><ul>' + links.map(function (l) {
        return '<li><a href="' + esc(safeUrl(l.url)) + '" target="_blank" rel="noopener">' + esc(l.label || l.url) + " &nearr;</a></li>";
      }).join("") + "</ul></section>";
    }
    html += '</div><dialog class="pdf-dialog"><div class="bar"><span></span><button type="button">Close</button></div><iframe title="Print edition"></iframe></dialog>' + footer(site);
    root.innerHTML = html;
    document.title = "Archive | " + site.name;

    var dlg = $(".pdf-dialog", root), frame = $("iframe", dlg);
    root.addEventListener("click", function (ev) {
      var pdf = ev.target.closest("[data-pdf]");
      var tog = ev.target.closest("[data-toggle]");
      if (pdf) {
        $(".bar span", dlg).textContent = pdf.getAttribute("data-title") + " (print edition)";
        frame.src = pdf.getAttribute("data-pdf");
        dlg.showModal();
      } else if (tog) {
        var grid = root.querySelector('[data-stories="' + CSS.escape(tog.getAttribute("data-toggle")) + '"]');
        grid.hidden = !grid.hidden;
        tog.setAttribute("aria-expanded", String(!grid.hidden));
      }
    });
    $(".bar button", dlg).addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("close", function () { frame.src = "about:blank"; });
    dlg.addEventListener("click", function (ev) { if (ev.target === dlg) dlg.close(); });

    // Opening archive.html#Fall%202025 from the front page expands that edition.
    var hash = decodeURIComponent(location.hash.slice(1));
    if (hash) {
      var btn = root.querySelector('[data-toggle="' + CSS.escape(hash) + '"]');
      if (btn) btn.click();
      var row = document.getElementById(hash);
      if (row) row.scrollIntoView();
    }
  }

  // ---------- Boot ----------

  var PAGES = { home: renderHome, article: renderArticle, archive: renderArchive };

  window.ITM = { markdown: markdown, esc: esc, loadContent: loadContent, sortArticles: sortArticles, archiveLinks: archiveLinks };

  document.addEventListener("DOMContentLoaded", function () {
    var root = document.getElementById("app");
    var page = PAGES[document.body.getAttribute("data-page")];
    if (!root || !page) return;
    loadContent().then(function (data) { page(root, data); }).catch(function (err) {
      console.error(err);
      root.innerHTML = '<p class="status-msg">Sorry, the newspaper couldn’t load right now. Please refresh the page.</p>';
    });
  });
})();
