/* In the Middle — the editor (editor.html).
 *
 * How it works, in short:
 *   - An editor signs in with a GitHub access token (see HANDOFF.md for how to get one).
 *   - The editor reads content/site.json and content/articles.json straight from GitHub.
 *   - Every Publish / Save writes the changed file back to GitHub as a commit.
 *     GitHub Pages then rebuilds the site, which takes about a minute.
 *   - Before each save it re-reads the file, so two editors working at once don't erase each other.
 */
(function () {
  "use strict";

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return window.ITM.esc(s); };

  var ARTICLES = "content/articles.json";
  var SITE = "content/site.json";

  var state = {
    token: null, login: null, repo: "TheEd31/in-the-middle", branch: "main",
    site: null, articles: [],
    current: null, isNew: false, dirty: false, slugTouched: false,
    filter: null, orderDirty: false,
    edDraft: null, setDraft: null,
    localImages: {}
  };

  // ---------- Storage (wrapped: private windows can refuse it) ----------

  var store = {
    get: function (k) { try { return localStorage.getItem(k) || sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v, remember) { try { (remember ? localStorage : sessionStorage).setItem(k, v); } catch (e) { /* signed in for this page only */ } },
    clear: function (k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) { /* nothing to clear */ } }
  };

  // ---------- Text helpers ----------

  function b64encodeBytes(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64encode(str) { return b64encodeBytes(new TextEncoder().encode(str)); }
  function b64decode(b64) {
    var bin = atob(b64.replace(/\s/g, ""));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function slugify(s) {
    return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function sectionName(id) {
    var s = (state.site.sections || []).filter(function (x) { return x.id === id; })[0];
    return s ? s.name : "No section";
  }

  function upcomingEditions() {
    var names = state.site.editions.map(function (e) { return e.name; });
    var i = names.indexOf(state.site.currentEdition);
    return i > 0 ? names.slice(0, i) : [];
  }

  // ---------- GitHub API ----------

  function ApiError(status, message) { this.status = status; this.message = message; }
  ApiError.prototype = Object.create(Error.prototype);

  function gh(path, opts) {
    opts = opts || {};
    var headers = {
      Accept: opts.accept || "application/vnd.github+json",
      Authorization: "Bearer " + state.token,
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (opts.body) headers["Content-Type"] = "application/json";
    return fetch("https://api.github.com" + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store"
    }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          throw new ApiError(res.status, j.message || res.statusText);
        });
      }
      if (opts.raw) return res.text();
      return res.status === 204 ? null : res.json();
    }, function () {
      throw new ApiError(0, "Couldn't reach GitHub. Check your internet connection and try again.");
    });
  }

  function contentsPath(p) {
    return "/repos/" + state.repo + "/contents/" + p.split("/").map(encodeURIComponent).join("/");
  }

  function readJson(path) {
    var url = contentsPath(path) + "?ref=" + encodeURIComponent(state.branch);
    return gh(url).then(function (meta) {
      // Files over 1 MB come back without content; fetch those as raw text instead.
      var text = meta.content && meta.encoding === "base64"
        ? Promise.resolve(b64decode(meta.content))
        : gh(url, { raw: true, accept: "application/vnd.github.raw+json" });
      return text.then(function (t) { return { data: JSON.parse(t), sha: meta.sha }; });
    });
  }

  function writeFile(path, base64, sha, message) {
    var body = { message: message, content: base64, branch: state.branch };
    if (sha) body.sha = sha;
    return gh(contentsPath(path), { method: "PUT", body: body });
  }

  // Read the newest copy, apply `change`, write it back. If someone else saved in between,
  // GitHub refuses the write (409), so read again and re-apply.
  function updateJson(path, change, message) {
    var attempt = 0;
    function go() {
      return readJson(path).then(function (file) {
        change(file.data);
        return writeFile(path, b64encode(JSON.stringify(file.data, null, 2) + "\n"), file.sha, message)
          .then(function () { return file.data; });
      }).catch(function (e) {
        if ((e.status === 409 || e.status === 422) && attempt++ < 2) return go();
        throw e;
      });
    }
    return go();
  }

  function commitMsg(text) { return text + " (via editor, @" + state.login + ")"; }

  function friendlyError(e) {
    if (e && e.status === 401) return "GitHub didn't accept your token. It may have expired. Sign out, then sign in with a new one.";
    if (e && e.status === 403) return "GitHub says you don't have permission to change the site. Ask the current editor to add you as a collaborator.";
    if (e && e.status === 404) return "GitHub couldn't find the site's files. Check that \"repo\" in content/site.json is right.";
    return (e && e.message) || "Something went wrong. Please try again.";
  }

  // ---------- Toast ----------

  var toastTimer;
  function toast(html, isError) {
    var t = $("#toast");
    t.innerHTML = html;
    t.className = "toast" + (isError ? " error" : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, isError ? 12000 : 7000);
  }

  function busy(btn, on, label) {
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || "Saving…"; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }

  function liveNote() {
    return " It'll be on the site in about a minute.";
  }

  // ---------- Sign-in ----------

  function signIn(token) {
    state.token = token.trim();
    return gh("/user").then(function (user) {
      return gh("/repos/" + state.repo).then(function (repo) {
        if (!repo.permissions || !repo.permissions.push) {
          throw new Error("You're signed in to GitHub as " + user.login + ", but that account can't edit the site yet. Ask the current editor to add you as a collaborator (see the Help guide).");
        }
        state.login = user.login;
      });
    });
  }

  function loadAll() {
    return Promise.all([readJson(SITE), readJson(ARTICLES)]).then(function (r) {
      state.site = r[0].data;
      state.site.editions = state.site.editions || [];
      state.site.sections = state.site.sections || [];
      state.articles = r[1].data.articles || [];
    });
  }

  function showSignin() {
    $("#signin").hidden = false;
    $("#app-shell").hidden = true;
    setTimeout(function () { $("#token").focus(); }, 0);
  }

  function enterApp() {
    $("#signin").hidden = true;
    $("#app-shell").hidden = false;
    $(".ed-tabs").hidden = false;
    $(".ed-user").hidden = false;
    $("#help-back").hidden = true;
    $("#who").textContent = "Signed in as " + state.login;
    route();
  }

  // ---------- Views / routing ----------

  function route() {
    var hash = location.hash.replace(/^#/, "");
    var parts = hash.split("/");
    var view = parts[0] || "articles";
    if (!state.login && view !== "help") { showSignin(); return; }
    if (["articles", "editions", "archive", "settings", "help"].indexOf(view) === -1) view = "articles";

    $$("[data-view-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-view-panel") !== view; });
    $$(".ed-tabs a").forEach(function (a) { a.classList.toggle("on", a.getAttribute("data-view") === view); });

    if (view === "help") {
      $("#signin").hidden = true;
      $("#app-shell").hidden = false;
      if (!state.login) { $(".ed-tabs").hidden = true; $(".ed-user").hidden = true; $("#help-back").hidden = false; }
      loadHelp();
    } else if (view === "articles") {
      renderList();
      if (parts[1] && parts[1] !== state.current) openArticle(decodeURIComponent(parts[1]), true);
    } else if (view === "editions") {
      if (!state.edDraft) resetEdDraft();
      renderEditions();
    } else if (view === "archive") {
      if (!state.edDraft) resetEdDraft();
      if (!state.arDraft) resetArDraft();
      renderArchive();
    } else if (view === "settings") {
      if (!state.setDraft) state.setDraft = clone({ staff: state.site.staff || [], sections: state.site.sections, join: state.site.join || {}, name: state.site.name, tagline: state.site.tagline });
      renderSettings();
    }
  }

  var helpLoaded = false;
  function loadHelp() {
    if (helpLoaded) return;
    fetch("HANDOFF.md?v=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error();
      return r.text();
    }).then(function (md) {
      $("#help-body").innerHTML = window.ITM.markdown(md);
      helpLoaded = true;
    }).catch(function () {
      $("#help-body").innerHTML = "<p>Couldn't load the guide. It's the HANDOFF.md file in the GitHub repository.</p>";
    });
  }

  function confirmLeave() {
    if (!state.dirty) return true;
    if (confirm("You have changes to this article that aren't published. Throw them away?")) { state.dirty = false; return true; }
    return false;
  }

  // ---------- Article list ----------

  function listed() {
    var arr = state.filter === "*" ? state.articles : state.articles.filter(function (a) { return a.edition === state.filter; });
    return window.ITM.sortArticles(arr);
  }

  function renderList() {
    var f = $("#edition-filter");
    var names = state.site.editions.map(function (e) { return e.name; });
    var upcoming = upcomingEditions();
    if (!state.filter || (state.filter !== "*" && names.indexOf(state.filter) === -1)) state.filter = state.site.currentEdition;
    f.innerHTML = names.map(function (n) {
      var tag = n === state.site.currentEdition ? " (on front page)" : upcoming.indexOf(n) !== -1 ? " (not live yet)" : "";
      return '<option value="' + esc(n) + '">' + esc(n + tag) + "</option>";
    }).join("") + '<option value="*">All editions</option>';
    f.value = state.filter;

    var list = listed();
    var canMove = state.filter !== "*";
    $("#article-list").innerHTML = list.length ? list.map(function (a, i) {
      return '<li class="' + (a.slug === state.current ? "on" : "") + '"><button type="button" class="pick" data-slug="' + esc(a.slug) + '"><strong>' +
        (a.featured ? '<span class="star" title="Top story">&#9733;</span> ' : "") + esc(a.title || "Untitled") + "</strong><small>" +
        esc(sectionName(a.section)) + (state.filter === "*" ? " &middot; " + esc(a.edition) : "") + "</small></button>" +
        (canMove ? '<span class="move"><button type="button" data-move="-1" data-i="' + i + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move up">&#9650;</button>' +
          '<button type="button" data-move="1" data-i="' + i + '"' + (i === list.length - 1 ? " disabled" : "") + ' aria-label="Move down">&#9660;</button></span>' : "") +
        "</li>";
    }).join("") : '<li class="hint" style="padding:10px">No articles in this edition yet.</li>';
    $("#order-bar").hidden = !state.orderDirty;
  }

  function moveArticle(i, dir) {
    var list = listed();
    var j = i + dir;
    if (j < 0 || j >= list.length) return;
    var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    list.forEach(function (a, k) { a.order = k; });
    state.orderDirty = true;
    renderList();
  }

  // The order the editor chose locally, applied to a freshly read article list before saving.
  function applyOrder(list) {
    if (!state.orderDirty) return;
    var map = {};
    state.articles.forEach(function (a) { map[a.slug] = a.order; });
    list.forEach(function (a) { if (map[a.slug] != null) a.order = map[a.slug]; });
  }

  function saveOrder() {
    var btn = $("#save-order");
    busy(btn, true);
    updateJson(ARTICLES, function (d) { applyOrder(d.articles); }, commitMsg("Reorder articles for " + state.filter))
      .then(function (data) {
        state.articles = data.articles; state.orderDirty = false;
        renderList();
        toast("Order saved." + liveNote());
      })
      .catch(function (e) { toast(esc(friendlyError(e)), true); })
      .then(function () { busy(btn, false); });
  }

  // ---------- Article form ----------

  function fillSelect(sel, options, value) {
    var opts = options.slice();
    if (value && !opts.some(function (o) { return o.value === value; })) opts.push({ value: value, label: value });
    sel.innerHTML = opts.map(function (o) { return '<option value="' + esc(o.value) + '">' + esc(o.label) + "</option>"; }).join("");
    sel.value = value || (opts[0] && opts[0].value) || "";
  }

  function openArticle(slug, fromRoute) {
    if (!confirmLeave()) { if (fromRoute) history.replaceState(null, "", "#articles/" + (state.current || "")); return; }
    var a = slug ? state.articles.filter(function (x) { return x.slug === slug; })[0] : null;
    if (slug && !a) { toast("That article doesn't exist anymore.", true); closeForm(); return; }

    state.current = a ? a.slug : null;
    state.isNew = !a;
    state.slugTouched = !!a;
    var d = a || {
      title: "", slug: "", section: (state.site.sections[0] || {}).id || "", authors: "", summary: "",
      image: "", imageCaption: "", thumbnail: "", look: "auto", edition: state.filter && state.filter !== "*" ? state.filter : state.site.currentEdition,
      date: today(), featured: false, body: ""
    };

    $("#f-title").value = d.title || "";
    $("#f-slug").value = d.slug || "";
    fillSelect($("#f-section"), state.site.sections.map(function (s) { return { value: s.id, label: s.name }; }), d.section);
    fillSelect($("#f-edition"), state.site.editions.map(function (e) { return { value: e.name, label: e.name }; }), d.edition);
    $("#f-authors").value = d.authors || "";
    $("#f-summary").value = d.summary || "";
    $("#f-date").value = d.date || "";
    $("#f-featured").checked = !!d.featured;
    $("#f-image").value = d.image || "";
    $("#f-caption").value = d.imageCaption || "";
    $("#f-thumb").value = d.thumbnail || "";
    $("#f-look").value = ["big", "thumb", "text"].indexOf(d.look) !== -1 ? d.look : "auto";
    $("#f-body").value = d.body || "";

    $("#form-title").textContent = a ? "Edit article" : "New article";
    $("#view-live").hidden = !a;
    if (a) $("#view-live").href = "article.html?a=" + encodeURIComponent(a.slug);
    $("#delete-btn").hidden = !a;
    $("#publish-btn").textContent = a ? "Publish changes" : "Publish";

    setMode("write");
    updatePhoto();
    updateThumb();
    updateCount();
    $("#no-article").hidden = true;
    $("#article-form").hidden = false;
    state.dirty = false;
    if (!fromRoute) history.replaceState(null, "", "#articles/" + (a ? encodeURIComponent(a.slug) : ""));
    renderList();
    if (!a) $("#f-title").focus();
  }

  function closeForm() {
    state.current = null; state.isNew = false; state.dirty = false;
    $("#article-form").hidden = true;
    $("#no-article").hidden = false;
    history.replaceState(null, "", "#articles");
    renderList();
  }

  function readForm() {
    return {
      slug: $("#f-slug").value.trim(),
      title: $("#f-title").value.trim(),
      section: $("#f-section").value,
      authors: $("#f-authors").value.trim(),
      summary: $("#f-summary").value.trim(),
      image: $("#f-image").value.trim(),
      imageCaption: $("#f-caption").value.trim(),
      thumbnail: $("#f-thumb").value.trim(),
      look: $("#f-look").value,
      edition: $("#f-edition").value,
      date: $("#f-date").value,
      featured: $("#f-featured").checked,
      body: $("#f-body").value.replace(/\s+$/, "")
    };
  }

  function uniqueSlug(base, except) {
    var s = base || "article", n = 2;
    var taken = function (x) { return state.articles.some(function (a) { return a.slug === x && a.slug !== except; }); };
    while (taken(s)) s = (base || "article") + "-" + n++;
    return s;
  }

  function publishArticle(ev) {
    ev.preventDefault();
    var a = readForm();
    var original = state.isNew ? null : state.current;
    if (!a.title) { toast("Give the article a headline first.", true); $("#f-title").focus(); return; }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)) { toast("The web address can only use lowercase letters, numbers and dashes.", true); $("#f-slug").focus(); return; }
    if (!a.body.trim()) { toast("The article doesn't have any text yet.", true); $("#f-body").focus(); return; }
    if (original && a.slug !== original &&
        !confirm("Changing the web address breaks any links people already shared to this article. Change it anyway?")) return;

    var btn = $("#publish-btn");
    busy(btn, true, "Publishing…");
    updateJson(ARTICLES, function (d) {
      var list = d.articles || (d.articles = []);
      if (list.some(function (x) { return x.slug === a.slug && x.slug !== original; })) {
        throw new Error("Another article already uses the web address \"" + a.slug + "\". Change it a little, e.g. add the year.");
      }
      var idx = -1;
      list.forEach(function (x, i) { if (x.slug === original) idx = i; });
      if (original && idx === -1) throw new Error("Someone deleted this article while you were editing it. Copy your text somewhere safe, then reload the page.");
      if (a.featured) list.forEach(function (x) { if (x.edition === a.edition) x.featured = false; });
      applyOrder(list);
      if (idx >= 0) {
        a.order = list[idx].edition === a.edition ? list[idx].order : nextOrder(list, a.edition);
        list[idx] = Object.assign({}, list[idx], a);
      } else {
        a.order = nextOrder(list, a.edition);
        list.push(a);
      }
    }, commitMsg((original ? "Update" : "Publish") + " article: " + a.title)).then(function (data) {
      state.articles = data.articles;
      state.orderDirty = false;
      state.dirty = false;
      var note = a.edition === state.site.currentEdition ? liveNote()
        : upcomingEditions().indexOf(a.edition) !== -1 ? " It will show on the front page when the " + esc(a.edition) + " edition goes live."
        : " It's filed under the " + esc(a.edition) + " edition in the Archive.";
      toast("Published “" + esc(a.title) + "”." + note + ' <a href="article.html?a=' + encodeURIComponent(a.slug) + '" target="_blank" rel="noopener">View</a>');
      state.filter = a.edition;
      openArticle(a.slug);
    }).catch(function (e) {
      toast(esc(friendlyError(e)), true);
    }).then(function () { busy(btn, false); });
  }

  function nextOrder(list, edition) {
    var max = -1;
    list.forEach(function (x) { if (x.edition === edition && typeof x.order === "number" && x.order > max) max = x.order; });
    return max + 1;
  }

  function deleteArticle() {
    var a = state.articles.filter(function (x) { return x.slug === state.current; })[0];
    if (!a) return;
    if (!confirm("Delete “" + a.title + "”? It will disappear from the site.\n\n(A copy stays in the GitHub history if you ever need it back.)")) return;
    var btn = $("#delete-btn");
    busy(btn, true, "Deleting…");
    updateJson(ARTICLES, function (d) {
      d.articles = (d.articles || []).filter(function (x) { return x.slug !== a.slug; });
    }, commitMsg("Delete article: " + a.title)).then(function (data) {
      state.articles = data.articles;
      state.dirty = false;
      closeForm();
      toast("Deleted “" + esc(a.title) + "”.");
    }).catch(function (e) { toast(esc(friendlyError(e)), true); })
      .then(function () { busy(btn, false); });
  }

  function updateCount() {
    var n = $("#f-summary").value.length;
    $("#summary-count").textContent = n ? "(" + n + " / 260)" : "";
  }

  function srcFor(path) { return state.localImages[path] || path; }

  function updatePhoto() {
    var src = $("#f-image").value.trim();
    var box = $("#photo-preview");
    box.innerHTML = src ? '<img alt="" src="' + esc(srcFor(src)) + '">' : "<span>No photo</span>";
    var img = $("img", box);
    if (img) img.onerror = function () { box.innerHTML = "<span>Can't show this image yet</span>"; };
    $("#remove-photo").hidden = !src;
  }

  function updateThumb() {
    var src = $("#f-thumb").value.trim();
    var box = $("#thumb-preview");
    var main = $("#f-image").value.trim();
    box.innerHTML = src ? '<img alt="" src="' + esc(srcFor(src)) + '">' : "<span>" + (main ? "Uses main photo" : "No thumbnail") + "</span>";
    var img = $("img", box);
    if (img) img.onerror = function () { box.innerHTML = "<span>Can't show this image yet</span>"; };
    $("#remove-thumb").hidden = !src;
  }

  function setMode(mode) {
    $$(".seg button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-mode") === mode); });
    var preview = mode === "preview";
    $("#f-body").hidden = preview;
    $("#toolbar").hidden = preview;
    $("#body-preview").hidden = !preview;
    if (preview) {
      var p = $("#body-preview");
      p.innerHTML = window.ITM.markdown($("#f-body").value) || '<p style="color:var(--muted)">Nothing written yet.</p>';
      $$("img", p).forEach(function (img) { img.src = srcFor(img.getAttribute("src")); });
    }
  }

  // ---------- Photos ----------

  function shrink(file, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = opts.max || 1600;
        // Thumbnails are cropped to a square from the middle of the photo.
        var sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
        if (opts.square) { var side = Math.min(sw, sh); sx = (sw - side) / 2; sy = (sh - side) / 2; sw = sh = side; }
        var scale = Math.min(1, max / Math.max(sw, sh));
        var c = document.createElement("canvas");
        c.width = Math.round(sw * scale);
        c.height = Math.round(sh * scale);
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error("Couldn't process that photo.")); }, "image/jpeg", 0.85);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("Couldn't open that photo. Try saving it as a JPG or PNG first (iPhone HEIC photos may not work)."));
      };
      img.src = url;
    });
  }

  function uploadPhoto(file, nameHint, opts) {
    if (!file) return Promise.reject(new Error("No file chosen."));
    if (!/^image\//.test(file.type)) return Promise.reject(new Error("That file isn't a picture."));
    return shrink(file, opts).then(function (blob) {
      var path = "images/" + today().slice(0, 7) + "-" + (slugify(nameHint).slice(0, 40) || "photo") + "-" + Math.random().toString(36).slice(2, 7) + ".jpg";
      return blob.arrayBuffer().then(function (buf) {
        return writeFile(path, b64encodeBytes(new Uint8Array(buf)), null, commitMsg("Add photo " + path));
      }).then(function () {
        state.localImages[path] = URL.createObjectURL(blob);
        return path;
      });
    });
  }

  // ---------- Body text tools ----------

  function insertText(ta, text) {
    ta.focus();
    var ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch (e) { ok = false; }
    if (!ok) {
      ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  function wrapSelection(ta, before, after, placeholder) {
    var s = ta.selectionStart, e = ta.selectionEnd;
    var sel = ta.value.slice(s, e) || placeholder;
    insertText(ta, before + sel + after);
    ta.setSelectionRange(s + before.length, s + before.length + sel.length);
  }

  function prefixLines(ta, prefix) {
    var v = ta.value;
    var s = v.lastIndexOf("\n", ta.selectionStart - 1) + 1;
    var e = v.indexOf("\n", ta.selectionEnd);
    if (e === -1) e = v.length;
    ta.setSelectionRange(s, e);
    var lines = v.slice(s, e).split("\n").map(function (l) {
      return l.indexOf(prefix) === 0 ? l.slice(prefix.length) : prefix + l.replace(/^(#{1,3} |> |- )/, "");
    });
    insertText(ta, lines.join("\n"));
  }

  function format(kind) {
    var ta = $("#f-body");
    if (kind === "bold") wrapSelection(ta, "**", "**", "bold text");
    else if (kind === "italic") wrapSelection(ta, "*", "*", "italic text");
    else if (kind === "heading") prefixLines(ta, "## ");
    else if (kind === "quote") prefixLines(ta, "> ");
    else if (kind === "list") prefixLines(ta, "- ");
    else if (kind === "divider") insertText(ta, "\n\n---\n\n");
    else if (kind === "link") {
      var url = prompt("Paste the link address (starts with https://):");
      if (!url) return;
      if (!/^(https?:|mailto:)/i.test(url.trim())) url = "https://" + url.trim();
      wrapSelection(ta, "[", "](" + url.trim() + ")", "link text");
    }
  }

  // Turn HTML from the clipboard (Google Docs, Word, web pages) into the Markdown the site uses.
  function htmlToMarkdown(html) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var blocks = [], run = "", photos = 0;
    var BLOCKS = "p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,hr,table";

    function style(el) { return (el.getAttribute && el.getAttribute("style")) || ""; }
    function isBold(el) {
      var st = style(el);
      if (/font-weight:\s*(normal|[1-5]00)/i.test(st)) return false;
      return el.tagName === "B" || el.tagName === "STRONG" || /font-weight:\s*(bold|[6-9]00)/i.test(st);
    }
    function isItalic(el) {
      var st = style(el);
      if (/font-style:\s*normal/i.test(st)) return false;
      return el.tagName === "I" || el.tagName === "EM" || /font-style:\s*italic/i.test(st);
    }
    function cleanHref(h) {
      var m = h.match(/^https?:\/\/(www\.)?google\.com\/url\?(.*)$/);
      if (m) { var q = new URLSearchParams(m[2]).get("q"); if (q) return q; }
      return h;
    }
    function clean(s) {
      return s.replace(/\*\*\*\*/g, "").replace(/\*\*\s*\*\*/g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    function inlineMd(node) {
      var out = "";
      Array.prototype.forEach.call(node.childNodes, function (ch) {
        if (ch.nodeType === 3) { out += ch.nodeValue.replace(/[\s ]+/g, " "); return; }
        if (ch.nodeType !== 1) return;
        var t = ch.tagName;
        if (t === "BR") { out += "\n"; return; }
        if (t === "IMG") { photos++; return; }
        if (t === "STYLE" || t === "SCRIPT" || t === "META" || t === "TITLE") return;
        var inner = inlineMd(ch);
        if (t === "A" && /^(https?:|mailto:)/i.test(ch.getAttribute("href") || "") && inner.trim()) {
          inner = "[" + inner.trim() + "](" + cleanHref(ch.getAttribute("href")) + ")";
        }
        var b = isBold(ch), i = isItalic(ch);
        if ((b || i) && inner.trim() && !/^\s*\[/.test(inner)) {
          var m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
          inner = m[1] + (b ? "**" : "") + (i ? "*" : "") + m[2] + (i ? "*" : "") + (b ? "**" : "") + m[3];
        }
        out += inner;
      });
      return out;
    }
    function flushRun() { var t = clean(run); if (t) blocks.push(t); run = ""; }
    function walk(node) {
      Array.prototype.forEach.call(node.childNodes, function (ch) {
        if (ch.nodeType === 3) { run += ch.nodeValue.replace(/[\s ]+/g, " "); return; }
        if (ch.nodeType !== 1) return;
        var t = ch.tagName, txt;
        if (t === "STYLE" || t === "SCRIPT" || t === "META" || t === "TITLE") return;
        if (/^H[1-6]$/.test(t)) {
          flushRun();
          txt = clean(inlineMd(ch)).replace(/\*/g, "").replace(/\n/g, " ");
          if (txt) blocks.push((t === "H1" || t === "H2" ? "## " : "### ") + txt);
        } else if (t === "P") {
          flushRun();
          txt = clean(inlineMd(ch));
          if (txt) blocks.push(txt);
          else if (ch.querySelector("img")) photos++;
        } else if (t === "UL" || t === "OL") {
          flushRun();
          var items = [];
          Array.prototype.forEach.call(ch.children, function (li) {
            if (li.tagName !== "LI") return;
            var x = clean(inlineMd(li)).replace(/\n+/g, " ");
            if (x) items.push((t === "OL" ? items.length + 1 + ". " : "- ") + x);
          });
          if (items.length) blocks.push(items.join("\n"));
        } else if (t === "HR") {
          flushRun(); blocks.push("---");
        } else if (t === "BLOCKQUOTE") {
          flushRun();
          txt = clean(inlineMd(ch));
          if (txt) blocks.push(txt.split("\n").map(function (l) { return "> " + l; }).join("\n"));
        } else if (t === "IMG") {
          photos++;
        } else if (t === "TABLE") {
          flushRun();
          $$("tr", ch).forEach(function (tr) {
            var cells = Array.prototype.map.call(tr.children, function (td) { return clean(inlineMd(td)).replace(/\n/g, " "); }).filter(Boolean);
            if (cells.length) blocks.push(cells.join(" — "));
          });
        } else if (ch.querySelector(BLOCKS) || t === "DIV" || t === "LI" || t === "SECTION" || t === "ARTICLE") {
          // A container (like the <b id="docs-internal-guid-..."> Google Docs wraps everything in)
          flushRun(); walk(ch); flushRun();
        } else {
          var wrap = document.createElement("span");
          wrap.appendChild(ch.cloneNode(true));
          run += inlineMd(wrap);
        }
      });
    }
    walk(doc.body);
    flushRun();
    return { markdown: blocks.join("\n\n"), photos: photos };
  }

  // ---------- Editions ----------

  function articleCount(name) {
    return state.articles.filter(function (a) { return a.edition === name; }).length;
  }

  function drivePreview(url) {
    url = (url || "").trim();
    var m = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || url.match(/drive\.google\.com\/open\?id=([\w-]+)/);
    return m ? "https://drive.google.com/file/d/" + m[1] + "/preview" : url;
  }

  function renderEditions() {
    var cur = state.site.currentEdition, upcoming = upcomingEditions();
    $("#edition-rows").innerHTML = state.edDraft.map(function (e, i) {
      var n = articleCount(e.name), isCur = e.name === cur, isUp = upcoming.indexOf(e.name) !== -1;
      return '<div class="edition-card' + (isCur ? " current" : "") + '"><header><div><h4>' + esc(e.name) +
        (isCur ? ' <span class="badge">On the front page</span>' : isUp ? ' <span class="badge">Not live yet</span>' : "") + "</h4>" +
        '<span class="meta">' + n + " article" + (n === 1 ? "" : "s") + (isCur || isUp ? "" : e.hidden ? " &middot; hidden from the Archive" : " &middot; in the Archive") + "</span></div>" +
        '<div class="row-actions">' +
        (isUp ? '<button class="btn small" type="button" data-golive="' + i + '">Put on front page</button>' : "") +
        '<button class="link-btn" type="button" data-rename="' + i + '">Rename</button>' +
        (!isCur && n === 0 && !e.pdf ? '<button class="link-btn danger" type="button" data-remove-ed="' + i + '">Remove</button>' : "") +
        "</div></header>" +
        '<div class="row two"><div><label>Description</label><input data-ed="' + i + '" data-key="description" value="' + esc(e.description || "") + '"></div>' +
        '<div><label>Print edition PDF (Google Drive link)</label><input data-ed="' + i + '" data-key="pdf" placeholder="https://drive.google.com/file/d/..." value="' + esc(e.pdf || "") + '"></div></div>' +
        bgControls(e, i) +
        "</div>";
    }).join("");
  }

  // ---------- Edition backgrounds ----------

  function bgOf(e) { return e.background || {}; }

  // Same recipe as body.has-edition-bg in style.css, drawn into the little preview box.
  function bgPreviewStyle(bg) {
    if (!bg.image && !bg.color) return "";
    var medium = bg.strength === "medium";
    var base = bg.color ? "color-mix(in srgb, " + bg.color + " " + (medium ? 26 : 14) + "%, #fbfaf7)" : "#fbfaf7";
    var style = "background-color:" + base + ";";
    if (bg.image) {
      var wash = "color-mix(in srgb, " + base + " " + (medium ? 82 : 91) + "%, transparent)";
      style += "background-image:linear-gradient(" + wash + "," + wash + "),url('" + srcFor(bg.image).replace(/'/g, "%27") + "');background-size:cover;background-position:center;";
    }
    return style;
  }

  function bgControls(e, i) {
    var bg = bgOf(e);
    return '<div class="bg-row"><div class="bg-preview" data-bg-preview="' + i + '" style="' + esc(bgPreviewStyle(bg)) + '">' +
      '<div class="mock"><i></i><i></i><i></i><i></i></div></div>' +
      '<div class="bg-controls">' +
      '<label>Page background <span class="optional">(optional: a light photo and/or color behind this edition\u2019s pages)</span></label>' +
      '<label class="btn small ghost file-btn">Upload background photo<input type="file" accept="image/*" data-bg-file="' + i + '"></label>' +
      '<input data-bg="' + i + '" data-bgkey="image" placeholder="or paste an image link" value="' + esc(bg.image || "") + '" style="flex:1;min-width:180px">' +
      '<span class="meta">Color</span><input type="color" data-bg="' + i + '" data-bgkey="color" value="' + esc(bg.color || "#9bcbeb") + '" aria-label="Background color">' +
      '<span class="meta" data-color-label="' + i + '">' + (bg.color ? esc(bg.color) : "none") + "</span>" +
      (bg.color ? '<button class="link-btn" type="button" data-bg-nocolor="' + i + '">No color</button>' : "") +
      '<select data-bg="' + i + '" data-bgkey="strength" aria-label="How strong">' +
      '<option value="light"' + (bg.strength !== "medium" ? " selected" : "") + ">Very light</option>" +
      '<option value="medium"' + (bg.strength === "medium" ? " selected" : "") + ">A bit stronger</option></select>" +
      (bg.image || bg.color ? '<button class="link-btn danger" type="button" data-bg-remove="' + i + '">Remove background</button>' : "") +
      "</div></div>";
  }

  function cleanBackground(bg) {
    if (!bg || (!bg.image && !bg.color)) return undefined;
    return { image: (bg.image || "").trim(), color: bg.color || "", strength: bg.strength === "medium" ? "medium" : "light" };
  }

  function saveSite(change, message, btn) {
    if (btn) busy(btn, true);
    return updateJson(SITE, change, commitMsg(message)).then(function (data) {
      state.site = data;
      state.site.editions = state.site.editions || [];
      state.site.sections = state.site.sections || [];
      return data;
    }).catch(function (e) {
      toast(esc(friendlyError(e)), true);
      throw e;
    }).then(function (d) { if (btn) busy(btn, false); return d; }, function (e) { if (btn) busy(btn, false); throw e; });
  }

  function addEdition() {
    var name = $("#ne-name").value.trim(), desc = $("#ne-desc").value.trim();
    if (!name) { toast("Give the new edition a name, like “Winter 2027”.", true); return; }
    if (state.site.editions.some(function (e) { return e.name.toLowerCase() === name.toLowerCase(); })) { toast("There's already an edition called " + esc(name) + ".", true); return; }
    saveSite(function (d) {
      d.editions = d.editions || [];
      d.editions.unshift({ name: name, description: desc, pdf: "" });
    }, "Add edition: " + name, $("#new-edition")).then(function () {
      $("#ne-name").value = ""; $("#ne-desc").value = "";
      resetEdDraft();
      renderEditions();
      toast("Added the " + esc(name) + " edition. Write its articles now (choose “" + esc(name) + "” as their edition). When they're ready, click <strong>Put on front page</strong>.");
    }).catch(function () {});
  }

  function goLive(i) {
    var name = state.edDraft[i].name;
    var n = articleCount(name);
    if (!confirm("Put the " + name + " edition on the front page now?\n\nIt has " + n + " article" + (n === 1 ? "" : "s") + ". The " + state.site.currentEdition + " edition will move to the Archive.")) return;
    saveSite(function (d) { d.currentEdition = name; }, "Make " + name + " the current edition").then(function () {
      resetEdDraft();
      state.filter = name;
      renderEditions();
      toast("The " + esc(name) + " edition is now on the front page." + liveNote());
    }).catch(function () {});
  }

  function renameEdition(i) {
    var old = state.edDraft[i].name;
    var name = (prompt("New name for the “" + old + "” edition:", old) || "").trim();
    if (!name || name === old) return;
    if (state.site.editions.some(function (e) { return e.name.toLowerCase() === name.toLowerCase(); })) { toast("There's already an edition called " + esc(name) + ".", true); return; }
    // Articles first: if that fails nothing has changed yet.
    updateJson(ARTICLES, function (d) {
      (d.articles || []).forEach(function (a) { if (a.edition === old) a.edition = name; });
    }, commitMsg("Rename edition " + old + " to " + name + " (articles)")).then(function (data) {
      state.articles = data.articles;
      return saveSite(function (d) {
        (d.editions || []).forEach(function (e) { if (e.name === old) e.name = name; });
        if (d.currentEdition === old) d.currentEdition = name;
      }, "Rename edition " + old + " to " + name);
    }).then(function () {
      state.edDraft[i].name = name;
      state.edKnown = (state.edKnown || []).map(function (n) { return n === old ? name : n; });
      if (state.filter === old) state.filter = name;
      renderEditions();
      toast("Renamed to " + esc(name) + ".");
    }).catch(function (e) { toast(esc(friendlyError(e)), true); });
  }

  function saveEditions() {
    var draft = state.edDraft;
    saveSite(function (d) {
      d.editions = mergeEditions(d.editions || [], draft);
    }, "Update editions", $("#save-editions")).then(function () {
      resetEdDraft();
      renderEditions();
      toast("Editions saved." + liveNote());
    }).catch(function () {});
  }

  function resetEdDraft() {
    state.edDraft = clone(state.site.editions);
    state.edKnown = state.site.editions.map(function (e) { return e.name; });
  }

  // Put the edited edition list (state.edDraft) on top of the newest copy from GitHub.
  // Editions someone else added or removed in the meantime are left as they are.
  function mergeEditions(server, draft) {
    var known = {}, inDraft = {}, byName = {};
    (state.edKnown || []).forEach(function (n) { known[n] = true; });
    draft.forEach(function (x) { inDraft[x.name] = true; });
    server.forEach(function (e) { byName[e.name] = e; });
    var curAt = server.map(function (e) { return e.name; }).indexOf(state.site.currentEdition);
    var before = [], after = [];
    server.forEach(function (e, i) {
      if (!known[e.name] && !inDraft[e.name]) (curAt !== -1 && i > curAt ? after : before).push(e);
    });
    var mine = [];
    draft.forEach(function (x) {
      var e = byName[x.name];
      if (!e && known[x.name]) return; // someone else removed it
      var y = Object.assign({}, e || {}, { name: x.name, description: x.description || "", pdf: drivePreview(x.pdf) });
      var bg = cleanBackground(x.background);
      if (bg) y.background = bg; else delete y.background;
      if (x.hidden) y.hidden = true; else delete y.hidden;
      mine.push(y);
    });
    return before.concat(mine, after);
  }

  // ---------- Archive ----------

  function resetArDraft() {
    state.arDraft = { intro: state.site.archiveIntro || "", links: clone(window.ITM.archiveLinks(state.site)) };
    state.arDirty = false;
  }

  function arDirty() {
    state.arDirty = true;
    $("#ar-dirty").hidden = false;
  }

  function renderArchive() {
    var d = state.arDraft, eds = state.edDraft;
    var cur = eds.map(function (e) { return e.name; }).indexOf(state.site.currentEdition);
    if (cur < 0) cur = 0;
    $("#ar-intro").value = d.intro;
    $("#ar-links").innerHTML = d.links.map(function (l, i) {
      return '<div class="edit-row link-row"><div><label>Text</label><input data-link="' + i + '" data-key="label" value="' + esc(l.label || "") + '" placeholder="Web articles from 2025 (the old site)"></div>' +
        '<div><label>Link</label><input data-link="' + i + '" data-key="url" value="' + esc(l.url || "") + '" placeholder="https://..."></div>' +
        '<div class="row-actions"><button class="link-btn danger" type="button" data-remove-link="' + i + '">Remove</button></div></div>';
    }).join("") || '<p class="hint">No links yet.</p>';

    var last = eds.length - 1;
    $("#ar-rows").innerHTML = eds.slice(cur).map(function (e, k) {
      var i = cur + k, isCur = i === cur, n = articleCount(e.name);
      return '<div class="edition-card ar-card' + (isCur ? " current" : "") + (e.hidden && !isCur ? " is-hidden" : "") + '"><header>' +
        (isCur ? '<span class="move"></span>' :
          '<span class="move"><button type="button" data-ar-move="-1" data-i="' + i + '"' + (i === cur + 1 ? " disabled" : "") + ' aria-label="Move up">&#9650;</button>' +
          '<button type="button" data-ar-move="1" data-i="' + i + '"' + (i === last ? " disabled" : "") + ' aria-label="Move down">&#9660;</button></span>') +
        '<div class="ar-title"><h4>' + esc(e.name) + (isCur ? ' <span class="badge">On the front page</span>' : "") + "</h4>" +
        '<span class="meta">' + (n ? '<a href="#articles" data-ar-articles="' + i + '">' + n + " article" + (n === 1 ? "" : "s") + "</a>" : "No web articles") +
        (e.pdf ? " &middot; print PDF" : "") + "</span></div>" +
        '<div class="row-actions">' +
        (isCur ? '<span class="meta">Always shown</span>' :
          '<label class="check"><input type="checkbox" data-ar-show="' + i + '"' + (e.hidden ? "" : " checked") + "> Show</label>" +
          (n ? "" : '<button class="link-btn danger" type="button" data-ar-remove="' + i + '">Remove</button>')) +
        "</div></header>" +
        '<div class="row two"><div><label>Description</label><input data-ar="' + i + '" data-key="description" value="' + esc(e.description || "") + '"></div>' +
        '<div><label>Print edition PDF (Google Drive link)</label><input data-ar="' + i + '" data-key="pdf" placeholder="https://drive.google.com/file/d/..." value="' + esc(e.pdf || "") + '"></div></div>' +
        "</div>";
    }).join("");
    $("#ar-dirty").hidden = !state.arDirty;
  }

  function addOldEdition() {
    var name = $("#ao-name").value.trim(), pdf = $("#ao-pdf").value.trim(), desc = $("#ao-desc").value.trim();
    if (!name) { toast("Give the edition a name, like “Spring 2024”.", true); return; }
    var taken = state.edDraft.concat(state.site.editions).some(function (e) { return e.name.toLowerCase() === name.toLowerCase(); });
    if (taken) { toast("There's already an edition called " + esc(name) + ".", true); return; }
    state.edDraft.push({ name: name, description: desc, pdf: drivePreview(pdf) });
    $("#ao-name").value = ""; $("#ao-pdf").value = ""; $("#ao-desc").value = "";
    arDirty();
    renderArchive();
    toast("Added " + esc(name) + " to the bottom of the list. Click <strong>Save archive</strong> to make it final.");
  }

  function cleanLinks(links) {
    return links.map(function (l) {
      var url = (l.url || "").trim();
      if (url && !/^(https?:|mailto:)/i.test(url) && !/^[\w.\/-]+\.html/i.test(url)) url = "https://" + url.replace(/^\/+/, "");
      return { label: (l.label || "").trim(), url: url };
    }).filter(function (l) { return l.url; });
  }

  function saveArchive() {
    var draft = state.edDraft, ar = state.arDraft;
    saveSite(function (d) {
      d.editions = mergeEditions(d.editions || [], draft);
      var intro = ar.intro.trim();
      if (intro) d.archiveIntro = intro; else delete d.archiveIntro;
      d.archiveLinks = cleanLinks(ar.links);
      delete d.oldArticlesUrl;
    }, "Update archive", $("#save-archive")).then(function () {
      resetEdDraft();
      resetArDraft();
      renderArchive();
      toast("Archive saved." + liveNote() + ' <a href="archive.html" target="_blank" rel="noopener">View</a>');
    }).catch(function () {});
  }

  // ---------- Staff & sections ----------

  function renderSettings() {
    var d = state.setDraft;
    $("#staff-rows").innerHTML = d.staff.map(function (p, i) {
      return '<div class="edit-row staff-row"><div><label>Role</label><input data-staff="' + i + '" data-key="role" value="' + esc(p.role) + '" placeholder="Editor-in-Chief"></div>' +
        '<div><label>Name</label><input data-staff="' + i + '" data-key="name" value="' + esc(p.name) + '" placeholder="Jane Doe"></div>' +
        '<div class="row-actions"><button class="link-btn danger" type="button" data-remove-staff="' + i + '">Remove</button></div></div>';
    }).join("") || '<p class="hint">No one listed yet.</p>';

    $("#section-rows").innerHTML = d.sections.map(function (s, i) {
      return '<div class="edit-row section-row"><div><label>Name</label><input data-sec="' + i + '" data-key="name" value="' + esc(s.name) + '"></div>' +
        '<div><label>Description</label><input data-sec="' + i + '" data-key="description" value="' + esc(s.description || "") + '"></div>' +
        '<div class="row-actions"><span class="move"><button type="button" data-sec-move="-1" data-i="' + i + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move up">&#9650;</button>' +
        '<button type="button" data-sec-move="1" data-i="' + i + '"' + (i === d.sections.length - 1 ? " disabled" : "") + ' aria-label="Move down">&#9660;</button></span>' +
        '<button class="link-btn danger" type="button" data-remove-sec="' + i + '">Remove</button></div></div>';
    }).join("");

    $("#s-join").value = d.join.text || "";
    $("#s-contact-name").value = d.join.contactName || "";
    $("#s-contact-email").value = d.join.contactEmail || "";
    $("#s-name").value = d.name || "";
    $("#s-tagline").value = d.tagline || "";
  }

  function saveSettings() {
    var d = state.setDraft;
    d.join = { text: $("#s-join").value.trim(), contactName: $("#s-contact-name").value.trim(), contactEmail: $("#s-contact-email").value.trim() };
    d.name = $("#s-name").value.trim() || "In the Middle";
    d.tagline = $("#s-tagline").value.trim();
    d.staff = d.staff.filter(function (p) { return (p.role || "").trim() || (p.name || "").trim(); });
    d.sections = d.sections.filter(function (s) { return (s.name || "").trim(); });
    var used = {};
    d.sections.forEach(function (s) {
      if (!s.id) s.id = slugify(s.name) || "section";
      while (used[s.id]) s.id += "-2";
      used[s.id] = true;
    });
    saveSite(function (site) {
      site.staff = d.staff; site.sections = d.sections; site.join = d.join; site.name = d.name; site.tagline = d.tagline;
    }, "Update staff and sections", $("#save-settings")).then(function () {
      state.setDraft = null;
      route();
      toast("Saved." + liveNote());
    }).catch(function () {});
  }

  // ---------- Wiring ----------

  function bindUi() {
    $("#signin-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var btn = $("button[type=submit]", ev.target), err = $("#signin-error");
      err.textContent = "";
      busy(btn, true, "Signing in…");
      var token = $("#token").value;
      signIn(token).then(function () {
        store.set("itm-token", state.token, $("#remember").checked);
        return loadAll();
      }).then(function () {
        $("#token").value = "";
        enterApp();
      }).catch(function (e) {
        state.token = null; state.login = null;
        err.textContent = e.status === 401 ? "That token didn't work. Check that you copied all of it and that it hasn't expired." : friendlyError(e);
      }).then(function () { busy(btn, false); });
    });

    $("#signout").addEventListener("click", function () {
      if (!confirmLeave()) return;
      store.clear("itm-token");
      state.token = state.login = null;
      location.hash = "";
      showSignin();
    });

    $("#help-back").addEventListener("click", function () { location.hash = ""; showSignin(); });

    window.addEventListener("hashchange", route);
    window.addEventListener("beforeunload", function (ev) {
      if (state.dirty || state.orderDirty) { ev.preventDefault(); ev.returnValue = ""; }
    });

    // Article list
    $("#edition-filter").addEventListener("change", function (ev) { state.filter = ev.target.value; renderList(); });
    $("#new-article").addEventListener("click", function () { openArticle(null); });
    $("#article-list").addEventListener("click", function (ev) {
      var mv = ev.target.closest("[data-move]");
      if (mv) { moveArticle(+mv.getAttribute("data-i"), +mv.getAttribute("data-move")); return; }
      var pick = ev.target.closest("[data-slug]");
      if (pick) openArticle(pick.getAttribute("data-slug"));
    });
    $("#save-order").addEventListener("click", saveOrder);

    // Article form
    var form = $("#article-form");
    form.addEventListener("submit", publishArticle);
    form.addEventListener("input", function (ev) {
      state.dirty = true;
      if (ev.target.id === "f-title" && !state.slugTouched) $("#f-slug").value = uniqueSlug(slugify(ev.target.value), state.current);
      if (ev.target.id === "f-slug") state.slugTouched = true;
      if (ev.target.id === "f-summary") updateCount();
      if (ev.target.id === "f-image") { updatePhoto(); updateThumb(); }
      if (ev.target.id === "f-thumb") updateThumb();
    });
    form.addEventListener("change", function () { state.dirty = true; });
    $("#cancel-btn").addEventListener("click", function () {
      if (!confirmLeave()) return;
      if (state.isNew) closeForm(); else openArticle(state.current);
    });
    $("#delete-btn").addEventListener("click", deleteArticle);
    $$(".seg button").forEach(function (b) { b.addEventListener("click", function () { setMode(b.getAttribute("data-mode")); }); });
    $("#toolbar").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-fmt]");
      if (b) format(b.getAttribute("data-fmt"));
    });

    // Photos dropped or pasted into the article box are uploaded and placed where the cursor is.
    function imageFiles(list) {
      return Array.prototype.filter.call(list || [], function (f) { return /^image\//.test(f.type); });
    }
    function placePhotos(files) {
      var ta = $("#f-body");
      var at = [ta.selectionStart, ta.selectionEnd];
      toast("Uploading " + files.length + " photo" + (files.length === 1 ? "" : "s") + "…");
      files.reduce(function (p, file) {
        return p.then(function (paths) {
          return uploadPhoto(file, ($("#f-slug").value || "photo") + "-inline").then(function (path) { return paths.concat(path); });
        });
      }, Promise.resolve([])).then(function (paths) {
        ta.focus();
        ta.setSelectionRange(at[0], at[1]);
        insertText(ta, "\n\n" + paths.map(function (p) { return "![](" + p + ")"; }).join("\n\n") + "\n\n");
        toast("Photo added. To give it a caption, type it between the [ ] brackets. Then click <strong>Publish</strong>.");
      }).catch(function (e) { toast(esc(friendlyError(e)), true); });
    }
    $("#f-body").addEventListener("dragover", function (ev) {
      if (ev.dataTransfer && Array.prototype.some.call(ev.dataTransfer.items || [], function (i) { return i.kind === "file"; })) ev.preventDefault();
    });
    $("#f-body").addEventListener("drop", function (ev) {
      var files = imageFiles(ev.dataTransfer && ev.dataTransfer.files);
      if (!files.length) return;
      ev.preventDefault();
      placePhotos(files);
    });

    $("#f-body").addEventListener("paste", function (ev) {
      var pastedFiles = imageFiles(ev.clipboardData && ev.clipboardData.files);
      var plain = ev.clipboardData && ev.clipboardData.getData("text/plain");
      if (pastedFiles.length && !plain) { ev.preventDefault(); placePhotos(pastedFiles); return; }
      var html = ev.clipboardData && ev.clipboardData.getData("text/html");
      if (!html) return;
      var res = htmlToMarkdown(html);
      if (!res.markdown.trim()) return;
      ev.preventDefault();
      insertText(ev.target, res.markdown);
      if (res.photos) toast("Pasted the text. " + res.photos + " photo" + (res.photos === 1 ? " was" : "s were") + " left out: add photos with the <strong>Photo</strong> button.");
    });

    $("#remove-photo").addEventListener("click", function () {
      $("#f-image").value = ""; $("#f-caption").value = ""; state.dirty = true; updatePhoto(); updateThumb();
    });

    $("#remove-thumb").addEventListener("click", function () {
      $("#f-thumb").value = ""; state.dirty = true; updateThumb();
    });

    $("#f-thumb-file").addEventListener("change", function (ev) {
      var file = ev.target.files[0];
      ev.target.value = "";
      if (!file) return;
      toast("Uploading thumbnail…");
      uploadPhoto(file, ($("#f-slug").value || $("#f-title").value) + "-thumb", { square: true, max: 600 }).then(function (path) {
        $("#f-thumb").value = path;
        state.dirty = true;
        updateThumb();
        toast("Thumbnail uploaded. Remember to click <strong>Publish</strong>.");
      }).catch(function (e) { toast(esc(friendlyError(e)), true); });
    });

    $("#f-photo-file").addEventListener("change", function (ev) {
      var file = ev.target.files[0];
      ev.target.value = "";
      if (!file) return;
      toast("Uploading photo…");
      uploadPhoto(file, $("#f-slug").value || $("#f-title").value).then(function (path) {
        $("#f-image").value = path;
        state.dirty = true;
        updatePhoto();
        updateThumb();
        toast("Photo uploaded. Remember to click <strong>Publish</strong>.");
      }).catch(function (e) { toast(esc(friendlyError(e)), true); });
    });

    $("#inline-photo").addEventListener("change", function (ev) {
      var file = ev.target.files[0];
      ev.target.value = "";
      if (!file) return;
      var ta = $("#f-body");
      var at = [ta.selectionStart, ta.selectionEnd];
      var caption = (prompt("Caption for this photo (who's in it, who took it). Optional:") || "").replace(/[\[\]]/g, "");
      toast("Uploading photo…");
      uploadPhoto(file, ($("#f-slug").value || "photo") + "-inline").then(function (path) {
        ta.focus();
        ta.setSelectionRange(at[0], at[1]);
        insertText(ta, "\n\n![" + caption + "](" + path + ")\n\n");
        toast("Photo added to the article. Remember to click <strong>Publish</strong>.");
      }).catch(function (e) { toast(esc(friendlyError(e)), true); });
    });

    // Editions
    $("#new-edition").addEventListener("click", addEdition);
    $("#save-editions").addEventListener("click", saveEditions);
    function bgField(t) {
      var b = t.getAttribute("data-bg");
      if (b == null) return;
      var ed = state.edDraft[+b];
      ed.background = Object.assign({}, bgOf(ed));
      ed.background[t.getAttribute("data-bgkey")] = t.value;
      $('[data-bg-preview="' + b + '"]').setAttribute("style", bgPreviewStyle(ed.background));
      $('[data-color-label="' + b + '"]').textContent = ed.background.color || "none";
    }
    $("#edition-rows").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-ed");
      if (i != null) state.edDraft[+i][ev.target.getAttribute("data-key")] = ev.target.value;
      bgField(ev.target);
    });
    $("#edition-rows").addEventListener("change", function (ev) {
      bgField(ev.target);
      var b = ev.target.getAttribute("data-bg-file");
      if (b == null) return;
      var file = ev.target.files[0];
      ev.target.value = "";
      if (!file) return;
      var ed = state.edDraft[+b];
      toast("Uploading background…");
      uploadPhoto(file, ed.name + "-background", { max: 2000 }).then(function (path) {
        ed.background = Object.assign({}, bgOf(ed), { image: path });
        renderEditions();
        toast("Background uploaded. Click <strong>Save editions</strong> to use it.");
      }).catch(function (e) { toast(esc(friendlyError(e)), true); });
    });
    $("#edition-rows").addEventListener("click", function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-bg-nocolor")) {
        var ed1 = state.edDraft[+t.getAttribute("data-bg-nocolor")];
        ed1.background = Object.assign({}, bgOf(ed1), { color: "" });
        renderEditions();
      } else if (t.hasAttribute("data-bg-remove")) {
        delete state.edDraft[+t.getAttribute("data-bg-remove")].background;
        renderEditions();
      } else if (t.hasAttribute("data-golive")) goLive(+t.getAttribute("data-golive"));
      else if (t.hasAttribute("data-rename")) renameEdition(+t.getAttribute("data-rename"));
      else if (t.hasAttribute("data-remove-ed")) {
        var e = state.edDraft[+t.getAttribute("data-remove-ed")];
        if (confirm("Remove the empty “" + e.name + "” edition?")) {
          state.edDraft.splice(+t.getAttribute("data-remove-ed"), 1);
          renderEditions();
          toast("Click <strong>Save editions</strong> to make it final.");
        }
      }
    });

    // Archive
    $("#ar-intro").addEventListener("input", function (ev) { state.arDraft.intro = ev.target.value; arDirty(); });
    $("#ar-add-link").addEventListener("click", function () { state.arDraft.links.push({ label: "", url: "" }); arDirty(); renderArchive(); });
    $("#ar-links").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-link");
      if (i != null) { state.arDraft.links[+i][ev.target.getAttribute("data-key")] = ev.target.value; arDirty(); }
    });
    $("#ar-links").addEventListener("click", function (ev) {
      var i = ev.target.getAttribute("data-remove-link");
      if (i != null) { state.arDraft.links.splice(+i, 1); arDirty(); renderArchive(); }
    });
    $("#ar-rows").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-ar");
      if (i != null) { state.edDraft[+i][ev.target.getAttribute("data-key")] = ev.target.value; arDirty(); }
    });
    $("#ar-rows").addEventListener("change", function (ev) {
      var i = ev.target.getAttribute("data-ar-show");
      if (i == null) return;
      if (ev.target.checked) delete state.edDraft[+i].hidden; else state.edDraft[+i].hidden = true;
      arDirty();
      renderArchive();
    });
    $("#ar-rows").addEventListener("click", function (ev) {
      var t = ev.target, eds = state.edDraft;
      var mv = t.closest("[data-ar-move]");
      if (mv) {
        var i = +mv.getAttribute("data-i"), j = i + +mv.getAttribute("data-ar-move");
        var cur = eds.map(function (e) { return e.name; }).indexOf(state.site.currentEdition);
        if (j <= cur || j >= eds.length) return;
        var tmp = eds[i]; eds[i] = eds[j]; eds[j] = tmp;
        arDirty();
        renderArchive();
      } else if (t.hasAttribute("data-ar-remove")) {
        var k = +t.getAttribute("data-ar-remove");
        if (confirm("Remove “" + eds[k].name + "” from the Archive? It has no web articles, so only its name, description and PDF link are removed.")) {
          eds.splice(k, 1);
          arDirty();
          renderArchive();
          toast("Click <strong>Save archive</strong> to make it final.");
        }
      } else if (t.hasAttribute("data-ar-articles")) {
        ev.preventDefault();
        state.filter = eds[+t.getAttribute("data-ar-articles")].name;
        location.hash = "#articles";
      }
    });
    $("#ao-add").addEventListener("click", addOldEdition);
    $("#save-archive").addEventListener("click", saveArchive);

    // Staff & sections
    $("#add-staff").addEventListener("click", function () { state.setDraft.staff.push({ role: "", name: "" }); renderSettings(); });
    $("#add-section").addEventListener("click", function () { state.setDraft.sections.push({ id: "", name: "", description: "" }); renderSettings(); });
    $("#staff-rows").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-staff");
      if (i != null) state.setDraft.staff[+i][ev.target.getAttribute("data-key")] = ev.target.value;
    });
    $("#staff-rows").addEventListener("click", function (ev) {
      var i = ev.target.getAttribute("data-remove-staff");
      if (i != null) { state.setDraft.staff.splice(+i, 1); renderSettings(); }
    });
    $("#section-rows").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-sec");
      if (i != null) state.setDraft.sections[+i][ev.target.getAttribute("data-key")] = ev.target.value;
    });
    $("#section-rows").addEventListener("click", function (ev) {
      var secs = state.setDraft.sections;
      var mv = ev.target.closest("[data-sec-move]");
      if (mv) {
        var i = +mv.getAttribute("data-i"), j = i + +mv.getAttribute("data-sec-move");
        var tmp = secs[i]; secs[i] = secs[j]; secs[j] = tmp;
        renderSettings();
        return;
      }
      var r = ev.target.getAttribute("data-remove-sec");
      if (r != null) {
        var s = secs[+r];
        var n = state.articles.filter(function (a) { return a.section === s.id; }).length;
        if (n && !confirm(n + " article" + (n === 1 ? " is" : "s are") + " in “" + s.name + "”. They'll show under “More Stories” instead. Remove the section?")) return;
        secs.splice(+r, 1);
        renderSettings();
      }
    });
    $("#save-settings").addEventListener("click", saveSettings);
  }

  function boot() {
    bindUi();
    // Which GitHub repository to edit comes from the published site.json.
    fetch("content/site.json?v=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (s) {
      if (s.repo) state.repo = s.repo;
      if (s.branch) state.branch = s.branch;
    }).catch(function () { /* fall back to the defaults above */ }).then(function () {
      var saved = store.get("itm-token");
      if (!saved) { route(); return; }
      signIn(saved).then(loadAll).then(enterApp).catch(function (e) {
        state.token = state.login = null;
        if (e.status === 401) store.clear("itm-token");
        route();
        $("#signin-error").textContent = e.status === 401 ? "Your saved sign-in expired. Please sign in again." : friendlyError(e);
      });
    });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
