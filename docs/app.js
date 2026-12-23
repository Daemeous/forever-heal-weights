(function () {
  "use strict";
  var W = window.ForeverWeights, $ = function (id) { return document.getElementById(id); };
  var an = null, result = null, view = "manaLimited", opts = {};
  var INPUTS = ["bonus", "intBonus", "sg", "casting", "spiBonus", "intHeal", "regen", "critPerInt", "lambda"];
  var STATS = [["healing", "Healing"], ["critPct", "+1% crit"], ["intellect", "Intellect"], ["spirit", "Spirit"], ["mp5", "MP5"]];

  $("build").textContent = FOREVER_SPELLS.meta.build;

  // ------------------------------------------------------------------ remembering where the last log is
  // Browsers never give a page a file's path. Chromium browsers (Chrome, Edge, Brave...) do give a file *handle* when the
  // file is opened through their picker or dropped, which can be kept in IndexedDB and re-read later, fresh from disk
  // (a log that is still being written comes back with the new lines). Other browsers just get the file's name shown.
  // The last report link and the last healer picked are small settings kept in localStorage. Every access is wrapped:
  // private windows or blocked site data just mean nothing is remembered.
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function idb(mode, fn) {
    return new Promise(function (ok, bad) {
      if (!window.indexedDB) { bad(new Error("no IndexedDB")); return; }
      var req;
      try { req = indexedDB.open("fhw", 1); } catch (e) { bad(e); return; }
      req.onupgradeneeded = function () { req.result.createObjectStore("handles"); };
      req.onerror = function () { bad(req.error); };
      req.onsuccess = function () {
        var db = req.result, tx = db.transaction("handles", mode), r = fn(tx.objectStore("handles"));
        tx.oncomplete = function () { db.close(); ok(r && r.result); };
        tx.onerror = tx.onabort = function () { db.close(); bad(tx.error); };
      };
    });
  }
  var CAN_HANDLE = typeof window.showOpenFilePicker === "function";
  function rememberFiles(files, handles) {
    lsSet("fhw:lastnames", files.map(function (f) { return f.name; }).join(", "));
    lsSet("fhw:lastwhen", String(Date.now()));
    if (handles && handles.length === files.length)
      idb("readwrite", function (st) { return st.put(handles, "last"); }).catch(function () {}).then(showLast);
    else idb("readwrite", function (st) { return st.delete("last"); }).catch(function () {}).then(showLast);
  }
  function showLast() {
    var names = lsGet("fhw:lastnames");
    if (!names) { $("lastlog").classList.add("hidden"); return Promise.resolve(); }
    var when = new Date(+lsGet("fhw:lastwhen") || Date.now()).toLocaleString();
    return idb("readonly", function (st) { return st.get("last"); }).catch(function () { return null; }).then(function (handles) {
      $("lastlog").classList.remove("hidden");
      if (handles && handles.length) {
        $("lastgo").classList.remove("hidden");
        $("lastinfo").textContent = names + " (opened " + when + ")";
        $("lastgo").onclick = function () { reopen(handles); };
      } else {
        $("lastgo").classList.add("hidden");
        $("lastinfo").textContent = "Last log: " + names + " (opened " + when + ")" +
          (CAN_HANDLE ? "" : ". This browser can't reopen files by itself: use Chrome, Edge or another Chromium browser for one-click reloads.");
      }
    });
  }
  function reopen(handles) {
    // permission to read again is asked once per visit; the button click counts as the required user action
    Promise.all(handles.map(function (h) {
      return (h.queryPermission ? h.queryPermission({ mode: "read" }) : Promise.resolve("granted")).then(function (p) {
        return p === "granted" ? p : h.requestPermission({ mode: "read" });
      }).then(function (p) {
        if (p !== "granted") throw new Error("Permission to read " + h.name + " was not given.");
        return h.getFile();
      });
    })).then(function (files) { load(files, handles); })
      .catch(function (e) { status("Couldn't reopen the last log: " + (e && e.message || e) + " It may have been moved or deleted.", true); });
  }
  $("lastforget").addEventListener("click", function (e) {
    e.preventDefault();
    lsSet("fhw:lastnames", null); lsSet("fhw:lastwhen", null);
    idb("readwrite", function (st) { return st.delete("last"); }).catch(function () {}).then(showLast);
  });
  showLast();

  // ------------------------------------------------------------------ file reading (chunked, stays responsive)
  var drop = $("drop"), file = $("file");
  function choose() {
    if (!CAN_HANDLE) { file.click(); return; }
    window.showOpenFilePicker({ multiple: true, id: "combatlogs", types: [{ description: "Combat logs", accept: { "text/plain": [".txt", ".log"] } }] })
      .then(function (hs) { return Promise.all(hs.map(function (h) { return h.getFile(); })).then(function (fs) { load(fs, hs); }); })
      .catch(function (e) { if (!e || e.name !== "AbortError") file.click(); });   // cancelled: nothing; other errors: the plain picker
  }
  drop.addEventListener("click", choose);
  drop.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } });
  drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", function () { drop.classList.remove("over"); });
  drop.addEventListener("drop", function (e) {
    e.preventDefault(); drop.classList.remove("over");
    var items = Array.prototype.slice.call(e.dataTransfer.items || []), files = e.dataTransfer.files;
    // handles must be requested during the drop event itself, before it returns
    var hp = items.filter(function (it) { return it.kind === "file" && it.getAsFileSystemHandle; }).map(function (it) { return it.getAsFileSystemHandle(); });
    if (!hp.length) { load(files); return; }
    var fileList = Array.prototype.slice.call(files);
    Promise.all(hp).then(function (hs) { load(fileList, hs.filter(function (h) { return h && h.kind === "file"; })); })
      .catch(function () { load(fileList); });
  });
  file.addEventListener("change", function () { load(file.files); });

  function load(list, handles) {
    var files = Array.prototype.slice.call(list || []).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    if (!files.length) return;
    if (handles) handles = handles.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    rememberFiles(files, handles);
    var total = files.reduce(function (s, f) { return s + f.size; }, 0), done = 0, t0 = performance.now();
    an = new W.Analyzer(FOREVER_SPELLS, window.FOREVER_TALENTS);
    $("progress").style.display = "block"; $("setup").classList.add("hidden"); $("results").classList.add("hidden"); $("totop").classList.add("hidden");
    var CH = 8 << 20, fi = 0, pos = 0, rest = "", dec = new TextDecoder("utf-8");
    status("Reading " + files.map(function (f) { return f.name; }).join(", ") + "…");
    function step() {
      if (fi >= files.length) return finish();
      var f = files[fi];
      f.slice(pos, pos + CH).arrayBuffer().then(function (buf) {
        pos += buf.byteLength; done += buf.byteLength;
        var last = pos >= f.size;
        var text = rest + dec.decode(buf, { stream: !last });
        var lines = text.split("\n");
        rest = last ? "" : lines.pop();
        for (var i = 0; i < lines.length; i++) an.line(lines[i]);
        if (last) { fi++; pos = 0; dec = new TextDecoder("utf-8"); }
        $("progress").firstElementChild.style.width = (100 * done / total).toFixed(1) + "%";
        setTimeout(step, 0);
      }).catch(function (e) { status("Could not read the file: " + e.message, true); });
    }
    function finish() {
      an.finish();
      var secs = ((performance.now() - t0) / 1000).toFixed(1);
      if (showHealers(W.healers(an)))
        status("Read " + an.lines.toLocaleString() + " events and " + an.encounters.length + " encounters in " + secs + " s.");
      else status("Read " + an.lines.toLocaleString() + " events in " + secs + " s, but found no Priest / Paladin / Shaman / Druid healing. Is Advanced Combat Logging on?", true);
    }
    step();
  }

  function showHealers(hs) {
    if (!hs.length) return false;
    var sel = $("who"); sel.innerHTML = "";
    var last = lsGet("fhw:who");                     // the healer picked last time, if this log has them
    hs.forEach(function (h) {
      var o = document.createElement("option");
      o.value = h.guid; o.textContent = h.name.split("-")[0] + " (" + h.cls + ", " + fmtK(h.eff) + " healing)";
      if (last && h.name.split("-")[0] === last) o.selected = true;
      sel.appendChild(o);
    });
    $("setup").classList.remove("hidden");
    pickHealer();
    return true;
  }

  // ------------------------------------------------------------------ source tabs
  document.querySelectorAll(".btn[data-src]").forEach(function (b) {
    b.addEventListener("click", function () { setSource(b.getAttribute("data-src")); });
  });
  function setSource(src) {
    document.querySelectorAll(".btn[data-src]").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-src") === src); });
    $("src-file").classList.toggle("hidden", src !== "file");
    $("src-wcl").classList.toggle("hidden", src !== "wcl");
    try { localStorage.setItem("fhw:src", src); } catch (e) {}
    if (src === "wcl") wclAuthNote();
  }

  // ------------------------------------------------------------------ Warcraft Logs
  var WCL = window.ForeverWCL, rep = null;
  function wclAuthNote() {
    var el = $("wclauth");
    if (!WCL.configured()) { el.innerHTML = '<b class="err">Not set up on this copy of the page yet</b> (no Warcraft Logs client ID in wcl-config.js).'; return; }
    if (WCL.signedIn()) { el.innerHTML = 'Signed in to Warcraft Logs. <a href="#" id="wclout">Sign out</a>'; $("wclout").onclick = function (e) { e.preventDefault(); WCL.signOut(); wclAuthNote(); }; }
    else el.textContent = "You will be asked to sign in when you load a report.";
  }
  function wclFail(e) {
    $("progress").style.display = "none";
    if (e && e.auth) { status("Signing in to Warcraft Logs…"); WCL.signIn($("wclurl").value).catch(wclFail); return; }
    status(e && e.message ? e.message : String(e), true);
  }
  $("wclgo").addEventListener("click", function () {
    var code = WCL.reportCode($("wclurl").value);
    if (!code) { status("That doesn't look like a Warcraft Logs report link (…/reports/<16 characters>).", true); return; }
    if (!WCL.configured()) { wclAuthNote(); status("The Warcraft Logs option isn't set up on this copy of the page.", true); return; }
    if (!WCL.signedIn()) { status("Signing in to Warcraft Logs…"); WCL.signIn($("wclurl").value).catch(wclFail); return; }
    lsSet("fhw:wclurl", $("wclurl").value.trim());
    status("Loading report " + code + "…");
    $("wclpick").classList.add("hidden"); $("setup").classList.add("hidden"); $("results").classList.add("hidden");
    WCL.loadReport(code).then(function (r) {
      rep = r;
      if (!r.healers.length) { status("No Priest / Paladin / Shaman / Druid healing found in “" + r.title + "”.", true); return; }
      var sel = $("wclwho"); sel.innerHTML = "";
      r.healers.forEach(function (h) {
        var o = document.createElement("option"); o.value = h.id;
        o.textContent = h.name + " (" + h.cls + ", " + fmtK(h.healing) + " healing)";
        if (h.name.split("-")[0] === lsGet("fhw:who")) o.selected = true;
        sel.appendChild(o);
      });
      $("wclpick").classList.remove("hidden");
      var nb = r.fights.filter(function (f) { return f.encounterID; }).length;
      status("“" + r.title + "”" + (r.zone ? " (" + r.zone.name + ")" : "") + ": " + nb + " boss pulls. Pick a healer and press Analyse.");
      wclAuthNote();
    }).catch(wclFail);
  });
  $("wclrun").addEventListener("click", function () {
    if (!rep) return;
    var id = +$("wclwho").value, h = rep.healers.filter(function (x) { return x.id === id; })[0];
    lsSet("fhw:who", h.name.split("-")[0]);
    $("progress").style.display = "block"; $("progress").firstElementChild.style.width = "0%";
    status("Downloading " + h.name + "'s events…");
    var t0 = performance.now();
    WCL.loadEvents(rep, id, function (n, frac) {
      $("progress").firstElementChild.style.width = (100 * Math.min(1, frac)).toFixed(1) + "%";
      status("Downloaded " + n.toLocaleString() + " events…");
    }).then(function (events) {
      wclSample(rep, events);
      an = WCL.feed(new W.Analyzer(FOREVER_SPELLS, window.FOREVER_TALENTS), rep, events).finish();
      var only = W.healers(an).filter(function (x) { return x.guid === "Player-" + id; });
      var secs = ((performance.now() - t0) / 1000).toFixed(1);
      if (showHealers(only)) status("Read " + events.length.toLocaleString() + " events and " + an.encounters.length + " boss pulls in " + secs + " s.");
      else status("Downloaded " + events.length.toLocaleString() + " events, but none of " + h.name + "'s heals could be read. Was Advanced Combat Logging on?", true);
    }).catch(wclFail);
  });

  // debug: a small sample of the raw API data, so the adapter's field assumptions can be checked
  function wclSample(r, events) {
    var pick = {}, out = [];
    events.forEach(function (e) { var k = e.type; pick[k] = (pick[k] || 0) + 1; if (pick[k] <= 25) out.push(e); });
    var blob = new Blob([JSON.stringify({ queries: WCL.debugInfo(), report: { code: r.code, startTime: r.startTime, endTime: r.endTime, fights: r.fights.slice(0, 15),
      actors: r.masterData.actors.length, sampleActors: r.masterData.actors.slice(0, 15) }, typeCounts: pick, events: out }, null, 1)], { type: "application/json" });
    var a = $("wcldebug");
    a.href = URL.createObjectURL(blob); a.download = "wcl-sample-" + r.code + ".json"; a.classList.remove("hidden");
  }

  $("wclremember").checked = WCL.remember();
  if (!$("wclurl").value && lsGet("fhw:wclurl")) $("wclurl").value = lsGet("fhw:wclurl");   // the last report, ready to load again
  $("wclremember").addEventListener("change", function () { WCL.remember($("wclremember").checked); });

  // finish a sign-in redirect, then continue loading the report that started it
  try { if (localStorage.getItem("fhw:src") === "wcl") setSource("wcl"); } catch (e) {}
  WCL.completeSignIn().then(function (resume) {
    if (resume) { setSource("wcl"); $("wclurl").value = resume; $("wclgo").click(); }
  }).catch(function (e) { setSource("wcl"); wclFail(e); });

  function status(msg, err) { var s = $("status"); s.textContent = msg; s.className = err ? "err" : "muted"; }

  // ------------------------------------------------------------------ inputs
  $("who").addEventListener("change", function () {
    var p = an && an.players[$("who").value];
    if (p) lsSet("fhw:who", p.name.split("-")[0]);
    pickHealer();
  });
  INPUTS.forEach(function (k) { $(k).addEventListener("input", recompute); });

  // inputs start from what the log itself shows (talents, and bonus healing solved from the heals); edits last for
  // this page visit only, so an old edit never silently overrides a new log
  var detected = null;
  var FM = ["fmMana", "fmSpi", "fmMp5", "fmO120", "fmO240", "fmO360", "fmO240c", "fmO360c"];
  FM.forEach(function (k) { $(k).addEventListener("input", recompute); });

  function pickHealer() {
    var guid = $("who").value, p = an.players[guid], d = W.defaults(p.mainClass);
    var fi = W.fightInputs(an, guid);
    $("fmMana").value = fi.maxMana || ""; $("fmSpi").value = fi.spirit || "";
    // the plain 2 / 4 / 6 min rows: potions and runes at the rate this player drank them in those boss fights
    var cs = fi.cons || { perSec: 0, n: {}, fights: 0, secs: 0 };
    [120, 240, 360].forEach(function (L) { $("fmO" + L).value = Math.round(cs.perSec * L / 100) * 100; });
    var used = Object.keys(cs.n).map(function (k) { return cs.n[k] + " x " + k; }).join(", ");
    $("fmcons").innerHTML = cs.fights ? "Read from the log: max mana and Spirit from " + cs.fights + " boss fight" + (cs.fights > 1 ? "s" : "") +
      " you healed (" + fmtT(cs.secs) + "); in them you used " + (used || "no mana potions or runes") + " = " + Math.round(cs.mana).toLocaleString() +
      " mana, " + cs.perSec.toFixed(1) + " per sec, which sets the plain 2 / 4 / 6 min rows." : "No boss fights you healed in this log: the plain rows use no consumables.";
    detected = W.detect(an, guid, window.FOREVER_TALENTS);
    if (detected.talents.length) for (var k in detected.inputs) d[k] = detected.inputs[k];
    if (detected.bonus) d.bonus = detected.bonus.value;
    INPUTS.forEach(function (k) { $(k).value = d[k]; });
    renderDetected();
    recompute();
  }

  function renderDetected() {
    var el = $("detected"), D = detected, parts = [];
    if (!D || (!D.talents.length && !D.bonus)) {
      el.innerHTML = "Couldn't read this healer's talents from the log, so the inputs are class defaults: please check them.";
      return;
    }
    if (D.bonus) {
      var sp = D.bonus.spells.map(function (x) { return esc(x.spell) + " " + Math.round(x.B); }).join(", ");
      parts.push("<b>Bonus healing ≈ " + D.bonus.value + "</b>, worked out from your heals (" + D.bonus.spells.length + " spell" +
        (D.bonus.spells.length > 1 ? "s" : "") + ": " + sp + "). It includes Spirit or Intellect turned into healing by talents, so it can be higher than the character sheet.");
    } else parts.push("<b>Bonus healing</b> couldn't be worked out (too few heals from full-coefficient ranks); enter it from your character sheet.");
    if (D.talents.length) {
      var t = D.talents.filter(function (x) { var f = x.fx; return f.int || f.spi || f.sg || f.intHeal || f.casting || (f.heal && f.heal.length); })
        .map(function (x) { return esc(x.name) + " " + x.rank + "/" + x.max; });
      parts.push("<b>Talents read from the log</b>: " + (t.join(", ") || "none that change these inputs") + ".");
    }
    el.innerHTML = parts.join(" ");
  }

  function recompute() {
    var guid = $("who").value;
    if (!guid) return;
    var o = {};
    INPUTS.forEach(function (k) { o[k] = parseFloat($(k).value) || 0; });
    opts = o;
    result = W.analyse(an, guid, o);
    var fv = function (k) { return parseFloat($(k).value) || 0; }, fm = { maxMana: fv("fmMana"), spirit: fv("fmSpi"), mp5: fv("fmMp5") };
    // plain 2 / 4 / 6 min fights (consumables as entered, 0 by default), plus 4 / 6 min with mana potions and runes
    result.fights = W.fights(result, o, [["f120", 120, ""], ["f240", 240, ""], ["f360", 360, ""],
                                         ["f240c", 240, "+ potion & rune"], ["f360c", 360, "+ 2 potions & 2 runes"]].map(function (x) {
      return { key: x[0], seconds: x[1], tag: x[2], maxMana: fm.maxMana, spirit: fm.spirit, mp5: fm.mp5, other: fv("fmO" + x[0].slice(1)) };
    }));
    result.fights.forEach(function (f) { result[f.key] = f; });
    render();
  }

  document.querySelectorAll(".btn[data-view]").forEach(function (b) {
    b.addEventListener("click", function () {
      view = b.getAttribute("data-view");
      document.querySelectorAll(".btn[data-view]").forEach(function (x) { x.classList.toggle("on", x === b); });
      render();
    });
  });

  // ------------------------------------------------------------------ rendering
  function fmtK(x) { return x >= 1e6 ? (x / 1e6).toFixed(2) + "M" : x >= 1e4 ? Math.round(x / 1e3) + "k" : Math.round(x).toLocaleString(); }
  function fmtT(s) { s = Math.round(s); return s >= 3600 ? Math.floor(s / 3600) + "h " + Math.floor(s % 3600 / 60) + "m" : s >= 60 ? Math.floor(s / 60) + "m " + (s % 60) + "s" : s + "s"; }
  function pct(x) { return Math.round(100 * x) + "%"; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // contents: one link per results section (panels carrying data-toc), so long result pages can jump to a section
  function buildToc() {
    var items = Array.prototype.filter.call(document.querySelectorAll("#results [data-toc], #ranksec [data-toc]"), function (el) { return !el.classList.contains("hidden"); });
    $("toc").innerHTML = "<h2>Contents</h2><ol>" + items.map(function (el) {
      return '<li><a href="#' + el.id + '">' + esc(el.getAttribute("data-toc")) + "</a></li>";
    }).join("") + "</ol>";
    $("totop").classList.remove("hidden");
  }

  // ------------------------------------------------------------------ spell ranks and downranking
  // The workbook's 'Spell ranks' sheet (docs/ranks.js + ranks-calc.js). Works without a log; a log fills in the stats once
  // per healer. Manual inputs are kept in this browser.
  var RK = window.FOREVER_RANKS, RC = window.ForeverRanks, rkIn = null, rkFor = null, rkRows = [];
  var RK_FIELDS = [["rkbonus", "bonus"], ["rkcrit", "crit"], ["rkspi", "spirit"], ["rkmana", "maxMana"], ["rkthr", "threshold"]];
  RK.builds.forEach(function (b, i) {
    var o = document.createElement("option"); o.value = i; o.textContent = b.cls + " · " + b.build; $("rkbuild").appendChild(o);
  });
  function rkShow() {
    $("rkbuild").value = rkIn.bi;
    RK_FIELDS.forEach(function (f) { $(f[0]).value = rkIn[f[1]]; });
  }
  function rkSave() { lsSet("fhw:rk", JSON.stringify(rkIn)); }
  (function rkInit() {
    var saved = null;
    try { saved = JSON.parse(lsGet("fhw:rk") || "null"); } catch (e) {}
    var bi = saved && RK.builds[saved.bi] ? saved.bi : 0;
    rkIn = Object.assign({ bi: bi }, RC.defaults(RK, bi), saved || {});
    rkShow();
  })();
  $("rkbuild").addEventListener("change", function () {
    var old = RC.defaults(RK, rkIn.bi), bi = +$("rkbuild").value, nw = RC.defaults(RK, bi);
    ["crit", "spirit"].forEach(function (k) { if (rkIn[k] === old[k]) rkIn[k] = nw[k]; });   // untouched class defaults follow the class
    rkIn.bi = bi; rkShow(); rkSave(); renderCalc();
  });
  RK_FIELDS.forEach(function (f) {
    $(f[0]).addEventListener("input", function () {
      var v = parseFloat($(f[0]).value);
      if (isFinite(v)) { rkIn[f[1]] = v; rkSave(); renderCalc(); }
    });
  });
  $("rkreset").addEventListener("click", function () {
    rkIn = Object.assign({ bi: rkIn.bi }, RC.defaults(RK, rkIn.bi)); rkFor = null;
    if (result) rkPrefill();
    rkShow(); rkSave(); renderCalc();
  });
  // from a log: the healer's class (Discipline if they cast Penance), bonus healing, Spirit and max mana
  function rkPrefill() {
    var r = result, cls = r.player.cls, spells = (r.whole && r.whole.spells) || [];
    var cand = RK.builds.map(function (b, i) { return i; }).filter(function (i) { return RK.builds[i].cls === cls; });
    if (!cand.length) return;
    var disc = spells.some(function (x) { return x.name === "Penance"; });
    var bi = cand.filter(function (i) { return /Discipline/.test(RK.builds[i].build) === disc; })[0];
    if (bi == null) bi = cand[0];
    var d = RC.defaults(RK, bi);
    rkIn.bi = bi; rkIn.crit = d.crit;
    if (opts.bonus) rkIn.bonus = Math.round(opts.bonus);
    if (+$("fmSpi").value) rkIn.spirit = +$("fmSpi").value;
    if (+$("fmMana").value) rkIn.maxMana = +$("fmMana").value;
    rkShow(); rkSave();
  }
  function renderCalc() {
    var b = RK.builds[rkIn.bi];
    rkRows = RC.calc(RK, rkIn.bi, rkIn);
    var used = { sg: b.sg, ws: b.spells.some(function (x) { return x.mod.ws; }), bloom: b.spells.some(function (x) { return x.mod.bloom; }) };
    $("rknote").innerHTML = "Talents as in the workbook's " + esc(b.cls + " " + b.build) + " build. Crit: type your character sheet's spell crit; talent crit " +
      "(Holy Specialization and the like) is added per spell. <b>Spirit</b> is used for " +
      (used.sg ? "Spiritual Guidance (25% of it added to bonus healing)" : used.bloom ? "Bloom (heals for your Spirit)" : "nothing in this build") +
      "; <b>max mana</b> " + (used.ws ? "for Water Shield globes (2% of it, at most one per cast, 3.5 sec cooldown)." : "is only used by Shaman Water Shield.");
    var last = null, fmt1 = function (x) { return x.toFixed(x < 10 ? 2 : 0); };
    $("allranks").innerHTML = "<thead><tr><th class=\"l\">Rank</th><th>Learned at</th><th>Bonus kept</th><th>Healing</th><th>Time</th>" +
      "<th>Mana</th><th>HPS</th><th>HPM</th><th>HPS vs max rank</th><th>HPM vs max rank</th><th class=\"l\"></th></tr></thead><tbody>" +
      rkRows.map(function (x) {
        var head = x.spell !== last ? '<tr class="sep"><td colspan="11"><b>' + esc(x.spell) + "</b>" + (x.note ? " · " + esc(x.note) : "") + "</td></tr>" : "";
        last = x.spell;
        return head + "<tr" + (x.best ? ' class="best"' : "") + "><td class=\"l\">R" + x.rank + (x.max ? " (max)" : "") +
          "</td><td>" + x.learn + "</td><td>" + pct(x.factor) + "</td><td>" + Math.round(x.heal).toLocaleString() + "</td><td>" + x.time.toFixed(2) +
          "</td><td>" + Math.round(x.mana).toLocaleString() + "</td><td>" + Math.round(x.hps).toLocaleString() + "</td><td>" +
          (x.hpm != null ? fmt1(x.hpm) : "mana-positive") + "</td><td>" + pct(x.hpsRel) + "</td><td>" + (x.hpmRel != null ? pct(x.hpmRel) : "–") +
          '</td><td class="l">' + (x.best ? '<span class="tag">best balance</span>' : "") + "</td></tr>";
      }).join("") + "</tbody>";
    renderLogRanks();
  }
  // every rank healed with in the log (whole log), joined to the calculator rows by heal spell ID
  function renderLogRanks() {
    if (!result) { $("rklogwrap").classList.add("hidden"); return; }
    $("rklogwrap").classList.remove("hidden");
    var byId = {};
    rkRows.forEach(function (x) { byId[x.id] = x; byId[x.spell + "|" + x.learn] = x; });   // heal ID, or spell + learn level
    var list = (result.whole && result.whole.ranks) || [];
    $("ranks").innerHTML = list.length ? "<thead><tr><th class=\"l\">Spell</th><th>Rank</th><th>Learned at</th><th>Bonus kept</th>" +
      "<th>Heals</th><th>Healing</th><th>Lost to the penalty</th><th>HPS vs max rank</th><th>HPM vs max rank</th></tr></thead><tbody>" +
      list.map(function (q) {
        var c = byId[q.sid] || byId[q.name + "|" + q.learn];
        return "<tr" + (q.factor >= 1 ? ' class="dim"' : "") + "><td class=\"l\">" + esc(q.name) + "</td><td>" + (q.rank ? "R" + q.rank : "–") + "</td><td>" + q.learn +
          "</td><td>" + pct(q.factor) + "</td><td>" + q.hits.toLocaleString() + "</td><td>" + fmtK(q.eff) + "</td><td>" + (q.lost >= 1 ? fmtK(q.lost) : "–") +
          "</td><td>" + (c ? pct(c.hpsRel) : "–") + "</td><td>" + (c && c.hpmRel != null ? pct(c.hpmRel) : c ? "mana-positive" : "–") + "</td></tr>";
      }).join("") + "</tbody>" : '<tbody><tr><td class="note">No heals in this log.</td></tr></tbody>';
  }
  renderCalc();

  function render() {
    var r = result, P = r.player;
    $("results").classList.remove("hidden");
    var who = result.player.name;
    if (rkFor !== who) { rkFor = who; rkPrefill(); }
    renderCalc();
    buildToc();
    $("rtitle").textContent = P.name.split("-")[0] + " · " + P.cls + (P.info ? " · " + P.info.int + " Int, " + P.info.spi + " Spirit" : "");
    $("viewnote").innerHTML = view === "throughput"
      ? "Mana treated as free: what makes your heals bigger. Use this if you rarely run low."
      : "Mana valued at <b>" + r.lambda.toFixed(2) + " healing per mana</b> (your healing per mana in boss fights, after talent discounts and refunds). Use this if you run dry.";
    $("viewnote").innerHTML += " Your crits heal for <b>\u00d7" + r.whole.critMult.toFixed(2) + "</b> (measured from your heals).";
    var cards = [["All boss fights", r.bosses], ["Whole log", r.whole], ["Trash and between pulls", r.trash]];
    $("cards").innerHTML = cards.filter(function (c) { return c[1] && c[1].healing; }).map(function (c) {
      var x = c[1], w = x[view];
      return '<div class="card"><h3>' + c[0] + '</h3><div class="meta">' + fmtT(x.duration) + " · " + fmtK(x.eff) + " healing · " + pct(x.overPct) +
        " overheal · " + x.hpm.toFixed(2) + " healing/mana · lowest mana " + pct(x.minMana) + '</div><div class="w"><span class="h">Stat</span><span class="h v">Worth (+healing)</span>' +
        STATS.map(function (s) { var v = w[s[0]]; return "<span>" + s[1] + '</span><span class="v">' + v.toFixed(2) + "</span>"; }).join("") +
        "</div></div>";
    }).join("");
    var base = r.bosses && r.bosses.spentHeal > 2000 ? "your boss fights" : "the whole log (no boss fights)";
    $("fcards").innerHTML = r.fights.length ? r.fights.map(function (f) {
      var spare = f.funded >= 1, w = f.manaLimited;
      return '<div class="card"><h3>' + esc(f.label.replace(" (estimate)", "")) + (spare ? ' <span class="tag">mana to spare</span>' : ' <span class="tag low">mana-limited</span>') +
        '</h3><div class="meta">' + Math.round(f.mana).toLocaleString() + " mana (" + f.regen.toFixed(1) + "/sec regen) · needs " + Math.round(f.need).toLocaleString() +
        " at your pace · funded " + pct(f.funded) + " · 1 mana = " + f.lambda.toFixed(3) + " healing" + '</div><div class="w"><span class="h">Stat</span><span class="h v">Worth (+healing)</span>' +
        STATS.map(function (s) { return "<span>" + s[1] + '</span><span class="v">' + w[s[0]].toFixed(2) + "</span>"; }).join("") +
        "</div></div>";
    }).join("") + '<p class="note" style="grid-column:1/-1;margin:0">From ' + base + "." + "</p>"
      : '<p class="note">Not enough healing with mana readings in this log to build the estimate.</p>';

    var max = {};
    STATS.forEach(function (s) { max[s[0]] = 0; });
    r.encounters.forEach(function (e) { if (e.healing) STATS.forEach(function (s) { max[s[0]] = Math.max(max[s[0]], e[view][s[0]]); }); });
    var head = "<tr><th>Encounter</th><th>Length</th><th>Healing</th><th>Overheal</th><th>Lowest mana</th>" +
      STATS.slice(1).map(function (s) { return "<th>" + s[1] + "</th>"; }).join("") + "</tr>";
    var rows = [], lastDay = null;
    r.encounters.forEach(function (e) {
      var day = new Date(e.start * 1000).toISOString().slice(0, 10), tod = new Date(e.start * 1000).toISOString().slice(11, 16);
      if (day !== lastDay) { rows.push('<tr class="sep"><td colspan="9">' + day + "</td></tr>"); lastDay = day; }
      var tags = (e.kill === false ? ' <span class="tag wipe">wipe</span>' : "") + (e.lowMana ? ' <span class="tag low">ran low</span>' : "");
      var dim = !e.healing || (view === "manaLimited" && e.minMana > 0.4);
      var cells = e.healing ? STATS.slice(1).map(function (s) {
        var v = e[view][s[0]], m = max[s[0]] || 1;
        return '<td class="cell"><div class="b" style="width:' + Math.min(100, 100 * v / m).toFixed(0) + '%"></div><span>' + v.toFixed(2) + "</span></td>";
      }).join("") : '<td colspan="4" class="muted" style="text-align:left">' + (e.offspec ? "off-spec (no healing talents): left out of every total" : "not healing (no healer-spell heals)") + "</td>";
      rows.push("<tr" + (dim ? ' class="dim"' : "") + '><td class="enc">' + esc(e.label) + ' <span class="muted">' + tod + "</span>" + tags + "</td><td>" + fmtT(e.duration) +
        "</td><td>" + fmtK(e.eff) + "</td><td>" + pct(e.overPct) + "</td><td>" + pct(e.minMana) + "</td>" + cells + "</tr>");
    });
    $("enc").innerHTML = "<thead>" + head + "</thead><tbody>" + (rows.join("") || '<tr><td colspan="9" class="muted">No encounters in this log.</td></tr>') + "</tbody>";

    renderSpellScopes();
    renderBags();
    renderBis();
    var rc = r.realCost, keys = Object.keys(rc).sort();
    $("costs").innerHTML = keys.length ? "<table><tr><th>Spell</th><th>Logged cost</th><th>Real cost</th></tr>" + keys.map(function (k) {
      var i = k.lastIndexOf("|");
      return "<tr><td>" + esc(k.slice(0, i)) + "</td><td>" + k.slice(i + 1) + "</td><td>" + rc[k] + "</td></tr>";
    }).join("") + "</table>" : "No mana readings found.";
  }

  // ------------------------------------------------------------------ per-spell table
  var scopeRows = [];
  function renderSpellScopes() {
    var r = result, sel = $("spscope"), keep = sel.value;
    scopeRows = [["All boss fights", r.bosses], ["Whole log", r.whole], ["Trash and between pulls", r.trash]].filter(function (x) { return x[1]; });
    r.encounters.forEach(function (e) {
      if (e.healing) scopeRows.push([e.label + " " + new Date(e.start * 1000).toISOString().slice(11, 16) + (e.kill === false ? " (wipe)" : ""), e]);
    });
    sel.innerHTML = scopeRows.map(function (x, i) { return '<option value="' + i + '">' + esc(x[0]) + "</option>"; }).join("");
    if (keep && +keep < scopeRows.length) sel.value = keep;
    renderSpells();
  }
  $("spscope").addEventListener("change", renderSpells);
  function renderSpells() {
    var row = scopeRows[+$("spscope").value || 0];
    if (!row) { $("spells").innerHTML = ""; return; }
    var list = row[1].spells || [], tot = row[1].eff || 1;
    $("spells").innerHTML = "<thead><tr><th>Spell</th><th>Casts</th><th>Mana</th><th>Healing</th><th>Share</th><th>Overheal</th><th>Crit</th><th>Healing per mana</th></tr></thead><tbody>" +
      list.map(function (x) {
        var hpm = x.mana > 0 ? (x.eff / x.mana).toFixed(2) : "–";
        return "<tr><td>" + esc(x.name) + "</td><td>" + (x.casts || "–") + "</td><td>" + (x.mana ? fmtK(x.mana) : "–") + "</td><td>" + fmtK(x.eff) +
          "</td><td>" + pct(x.eff / tot) + "</td><td>" + (x.eff + x.over > 0 && !x.absorb ? pct(x.over / (x.eff + x.over)) : "–") +
          "</td><td>" + (x.hits ? pct(x.crits / x.hits) : "–") + "</td><td>" + hpm + "</td></tr>";
      }).join("") + "</tbody>";
  }

  // ------------------------------------------------------------------ best in bags
  var bagExp = null;
  $("baggo").addEventListener("click", function () {
    try { bagExp = window.ForeverBags.parseExport($("bagtext").value); }
    catch (e) { bagExp = null; $("bagnote").innerHTML = '<span class="err">' + esc(e.message) + "</span>"; $("bags").innerHTML = ""; return; }
    renderBags(); renderBis();
  });
  $("bagscope").addEventListener("change", function () { renderBags(); renderBis(); });
  // what the on-use / proc estimates (bags.js procValue) need from the chosen scope; fight models use their base scope's
  // rates (casts per second of casting, healing per +1 healing) with the model's own healing per mana
  // a stat vector [healing, % crit, Int, Spirit, MP5] as text: "+25 healing, -15 Int, +13 Spirit" (zeros left out)
  var ST_NAMES = ["healing", "% crit", "Int", "Spirit", "MP5"];
  function fmtSt(st, signed) {
    if (!st) return "";
    var out = [];
    st.forEach(function (v, i) {
      if (Math.abs(v) < 0.05) return;
      var n = i === 1 ? (Math.round(Math.abs(v) * 10) / 10).toString() : Math.round(Math.abs(v)).toString();
      out.push((signed ? (v > 0 ? "+" : "\u2212") : (v < 0 ? "-" : "")) + n + (i === 1 ? "" : " ") + ST_NAMES[i]);
    });
    return out.join(", ");
  }
  function gearCtx() {
    var r = result, scope = r[$("bagscope").value] || r.whole, b = scope.base || scope;
    var act = b.rates && b.rates.active > 0 ? b.rates.active : b.duration;
    return { scope: scope, w: scope[view], lambda: view === "manaLimited" ? (scope.lambda != null ? scope.lambda : r.lambda) : 0,
             L: +$("fightlen").value || 240, r: b, h1: act > 0 ? b.healPerPoint / act : 0,
             pulls: r.pulls || [], policy: $("cdpolicy").value, countAll: ["whole", "trash"].indexOf($("bagscope").value) >= 0,
             spirit: r.player.info ? r.player.info.spi || 0 : 0, procs: window.FOREVER_PROCS };
  }
  function renderBags() {
    if (!bagExp || !result) return;
    var r = result, ctx = gearCtx(), w = ctx.w;
    var cls = bagExp.cls || r.player.cls, lvl = bagExp.level || 60;
    var B = window.ForeverBags.bestInBags(bagExp, cls, lvl, w, window.FOREVER_ITEMS, ctx);
    function cell(x, set) {
      return x ? esc(x.name) + ' <span class="muted">' + x.v.toFixed(0) + "</span>" :
        '<span class="muted">' + (set ? "none" : "empty, or an item without healer stats") + "</span>";
    }
    $("bags").innerHTML = "<thead><tr><th>Slot</th><th>Wearing</th><th>Best you own</th><th>Gain</th></tr></thead><tbody>" +
      B.rows.map(function (x) {
        var st = x.slot === "Set bonuses";
        var tag = x.set ? ' <span class="tag">' + esc(x.set) + "</span>" + (x.instead ? ' <span class="note">instead of ' + esc(x.instead.name) + " (" + x.instead.v.toFixed(0) + ")</span>" : "") : "";
        return "<tr" + (x.change || x.set ? "" : ' class="dim"') + "><td>" + x.slot + "</td><td>" + cell(x.cur, st) + "</td><td>" + (x.change ? "<b>" + cell(x.best, st) + "</b>" : cell(x.best, st)) + tag +
          "</td><td>" + (x.change ? (x.gain >= 0 ? "+" : "−") + Math.abs(x.gain).toFixed(0) +
          (fmtSt(x.dst, true) ? '<br><span class="note">' + fmtSt(x.dst, true) + "</span>" : "") : "") +
          (st && x.best && x.best.other && x.best.other.length ? '<br><span class="note">also: ' + esc(x.best.other.join("; ")) + "</span>" : "") + "</td></tr>";
      }).join("") + "</tbody>";
    $("bagnote").innerHTML = (bagExp.name ? esc(bagExp.name) + " \u00b7 " : "") + cls + " level " + lvl + " \u00b7 " + esc(bagExp.format || "export") +
      (bagExp.bank ? " (bank included)" : " (equipped + bags; no bank in this export)") + " \u00b7 " + B.owned + " items read" +
      (B.unknown ? " (" + B.unknown + " have no healer stats or aren't in the item data)" : "") +
      " \u00b7 values in +healing (" + (view === "manaLimited" ? "mana-limited" : "throughput") + ", " + $("bagscope").selectedOptions[0].text.toLowerCase() + ")" +
      " \u00b7 <b>total gain +" + B.total.toFixed(0) + " healing</b>" + (fmtSt(B.dst, true) ? " (" + fmtSt(B.dst, true) + ")" : "");
  }

  // ------------------------------------------------------------------ best in slot + enchants / consumables
  document.querySelectorAll(".bistier").forEach(function (c) { c.addEventListener("change", renderBis); });
  $("fightlen").addEventListener("input", function () { renderBags(); renderBis(); });
  $("cdpolicy").addEventListener("change", function () { renderBags(); renderBis(); });
  function renderBis() {
    if (!result) return;
    var r = result, ctx = gearCtx(), w = ctx.w, FB = window.ForeverBags;
    var tiers = {};
    document.querySelectorAll(".bistier").forEach(function (c) { if (c.checked) tiers[c.value] = 1; });
    var rows = FB.bisList(r.player.cls, 60, w, window.FOREVER_ITEMS, { n: 3, tiers: tiers, ctx: ctx });
    function it(x) {
      return x ? esc(x.name) + (x.proc ? ' <span class="tag">use / proc</span>' : "") + ' <span class="muted">' + x.v.toFixed(0) +
        '</span><br><span class="note">' + esc(x.src) + "</span>" : "";
    }
    var G = rows.gear;
    $("bisgear").innerHTML = "<thead><tr><th>Slot</th><th>Item</th><th>Worth</th><th></th></tr></thead><tbody>" +
      G.items.map(function (g) {
        return '<tr><td>' + esc(g.slot) + '</td><td class="enc" style="text-align:left">' + esc(g.it.name) + (g.it.proc ? ' <span class="tag">use / proc</span>' : "") +
          '<br><span class="note">' + esc(g.it.src) + "</span></td><td>" + g.it.v.toFixed(0) + '</td><td class="enc" style="text-align:left">' +
          (g.set ? '<span class="tag">' + esc(g.set) + "</span>" + (g.instead ? ' <span class="note">instead of ' + esc(g.instead.name) + " (" + g.instead.v.toFixed(0) + "): " +
            (fmtSt(FB.stAdd(FB.stOf(g.it), FB.stOf(g.instead), -1), true) || "same stats") + "</span>" : "") : "") +
          "</td></tr>";
      }).join("") +
      (G.sets.length ? G.sets.map(function (c) {
        var bon = [fmtSt(c.bst, true)].concat(c.other || []).filter(Boolean).join("; ");
        return '<tr><td>Set bonus</td><td class="enc" style="text-align:left">' + esc(c.name) + " (" + c.k + ' pieces)' + (bon ? '<br><span class="note">' + esc(bon) + "</span>" : "") +
          '</td><td>' + c.v.toFixed(0) + '</td><td class="note">net +' + c.gain.toFixed(0) + " vs the best single items" +
          (fmtSt(c.dst, true) ? "<br>stats: " + fmtSt(c.dst, true) + ((c.other || []).length ? " + the bonuses above" : "") : "") + "</td></tr>";
      }).join("") : '<tr><td>Set bonus</td><td class="note" colspan="3">none: no set bonus beats the best single items for these weights</td></tr>') +
      '<tr><td><b>Total</b></td><td class="note" style="text-align:left">' + fmtSt(G.st) + '</td><td><b>' + G.total.toFixed(0) + "</b></td><td></td></tr></tbody>";
    $("bis").innerHTML = "<thead><tr><th>Slot</th><th>Best</th><th>2nd</th><th>3rd</th><th>4th</th></tr></thead><tbody>" +
      rows.map(function (x) {
        return '<tr><td>' + x.slot + "</td>" + [0, 1, 2, 3].map(function (i) { return '<td class="enc" style="text-align:left">' + it(x.items[i]) + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody>";
    var ex = FB.extrasValues(window.FOREVER_EXTRAS, ctx);
    var tagNew = function (x) { return x.new ? ' <span class="tag">new</span>' : ""; };
    var tip = function (x) { return x.note || x.proc ? ' title="' + esc(x.note || x.proc) + '"' : ""; };
    var bySlot = {};
    ex.enchants.forEach(function (e) { (bySlot[e.slot] = bySlot[e.slot] || []).push(e); });
    // set bonuses: each set on its own against the #1 picks above, best number of pieces first
    var picked = {};
    (rows.setPick || []).forEach(function (c) { picked[c.sid] = c; });
    $("sets").innerHTML = (rows.sets || []).length ? "<thead><tr><th>Set</th><th>Wear</th><th>Bonuses counted</th><th>Bonus worth</th><th>Net vs the picks above</th></tr></thead><tbody>" +
      rows.sets.slice(0, 15).map(function (e) {
        var S = ctx.procs.sets[e.sid];
        var bon = S.b.filter(function (b) { return b.k <= e.k; }).map(function (b) {
          var pv = b.kind === "stat" ? null : FB.procValue(b, ctx);
          return b.k + "pc: " + esc(b.text) + (b.note ? ' <span class="note">(' + esc(b.note) + ")</span>" : "") +
            ' <span class="muted">' + FB.setBonusValue(b, ctx).toFixed(0) + "</span>" + (pv && pv.how ? ' <span class="note">(' + esc(pv.how) + ")</span>" : "");
        }).join("<br>");
        var pieces = e.pieces.map(function (o) { return esc(o.slot) + ": " + esc(o.it.name) + (o.loss > 0.5 ? ' <span class="note">(−' + o.loss.toFixed(0) + ")</span>" : ""); }).join("<br>");
        return "<tr" + (e.gain > 0.5 ? "" : ' class="dim"') + '><td class="enc">' + esc(e.name) + (picked[e.sid] ? ' <span class="tag">worth it</span>' : "") +
          '</td><td class="enc" style="text-align:left">' + e.k + " pieces<br>" + pieces + '</td><td class="enc" style="text-align:left">' + bon +
          "</td><td>" + e.v.toFixed(0) + "</td><td>" + (e.gain >= 0 ? "+" : "−") + Math.abs(e.gain).toFixed(0) + "</td></tr>";
      }).join("") + "</tbody>" : '<tbody><tr><td class="note">No set with a healer bonus among these sources.</td></tr></tbody>';
    $("ench").innerHTML = "<thead><tr><th>Slot</th><th>Enchant</th><th>Worth</th></tr></thead><tbody>" +
      Object.keys(bySlot).map(function (sl) {
        return bySlot[sl].sort(function (a, b) { return b.v - a.v; }).map(function (e, i) {
          return "<tr" + (i ? ' class="dim"' : "") + tip(e) + "><td>" + (i ? "" : esc(sl)) + '</td><td class="enc">' + esc(e.n) + tagNew(e) +
            (e.est ? ' <span class="note">(proc: ' + esc(e.est) + ")</span>" : e.proc ? ' <span class="note">(proc, not scored)</span>' : "") +
            "</td><td>" + e.v.toFixed(0) + "</td></tr>";
        }).join("");
      }).join("") + "</tbody>";
    $("cons").innerHTML = "<thead><tr><th>Item</th><th>Type</th><th>Worth</th><th>Mana \u2192 healing</th></tr></thead><tbody>" +
      ex.consumables.sort(function (a, b) { return b.v - a.v; }).map(function (c) {
        return "<tr" + tip(c) + '><td class="enc">' + esc(c.n) + tagNew(c) + "</td><td>" + c.kind + "</td><td>" + c.v.toFixed(0) +
          "</td><td>" + (c.manaHeal ? Math.round(c.manaHeal).toLocaleString() + (c.uses > 1 ? " (" + c.uses + " uses)" : "") : "") + "</td></tr>";
      }).join("") + "</tbody>";
    // on-use and proc items this class can use
    var own = {};
    if (bagExp) bagExp.owned.forEach(function (id) { own[id] = 1; });
    var TN = { P: "", V: "PvP", H: "Forever raid", R: "Classic raid", L: "later content", F: "other faction" };
    $("procs").innerHTML = "<thead><tr><th>Item</th><th>Effect</th><th>Effect worth</th><th>With its stats</th><th>How</th></tr></thead><tbody>" +
      FB.procList(r.player.cls, 60, ctx, window.FOREVER_ITEMS).map(function (x) {
        var tags = (own[x.id] ? ' <span class="tag">you own it</span>' : "") +
          (x.tier && TN[x.tier[0]] ? ' <span class="note">(' + TN[x.tier[0]] + ")</span>" : !x.tier ? ' <span class="note">(no known source)</span>' : "");
        return "<tr" + (x.pv > 0.5 ? "" : ' class="dim"') + ' title="' + esc(x.text) + '"><td class="enc">' + esc(x.name) + tags +
          '<br><span class="note">' + esc(x.src) + '</span></td><td class="enc" style="text-align:left">' + esc(x.text) +
          (x.note ? ' <span class="note">(' + esc(x.note) + ")</span>" : "") + "</td><td>" + (x.kind === "none" ? "–" : x.pv.toFixed(0)) +
          "</td><td>" + x.v.toFixed(0) + '</td><td class="note" style="text-align:left">' + esc(x.how) + "</td></tr>";
      }).join("") + "</tbody>";
  }

  // ------------------------------------------------------------------ copy a one-line summary (Discord etc.)
  $("copy").addEventListener("click", function () {
    if (!result) return;
    var r = result, b = r.bosses || r.whole, w = b[view], P = r.player;
    var txt = P.name.split("-")[0] + " (" + P.cls + ") \u2013 stat weights from " + (r.bosses ? "all boss fights" : "the whole log") + ", " +
      (view === "manaLimited" ? "mana-limited" : "throughput") + ", +1 healing = 1.00: " +
      STATS.slice(1).map(function (s) { return s[1] + " " + w[s[0]].toFixed(2); }).join(" \u00b7 ") +
      " (bonus healing " + Math.round(opts.bonus) + ", " + b.hpm.toFixed(2) + " healing/mana, " + pct(b.overPct) + " overheal) " + location.origin + location.pathname;
    function done() { $("copied").textContent = " Copied."; setTimeout(function () { $("copied").textContent = ""; }, 2500); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { fallback(); });
    else fallback();
    function fallback() {
      var ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { $("copied").textContent = " " + txt; }
      document.body.removeChild(ta);
    }
  });

  $("csv").addEventListener("click", function () {
    if (!result) return;
    var cols = ["encounter", "start", "kill", "seconds", "healing", "overheal_pct", "lowest_mana_pct", "healing_per_mana"];
    ["throughput", "manaLimited"].forEach(function (v) { STATS.forEach(function (s) { cols.push(v + "_" + s[0]); }); });
    var lines = [cols.join(",")];
    var all = [["All boss fights", result.bosses], ["Whole log", result.whole], ["Trash", result.trash]].concat(result.encounters.map(function (e) { return [e.label, e]; }));
    all.forEach(function (a) {
      var e = a[1]; if (!e) return;
      var row = ['"' + a[0].replace(/"/g, '""') + '"', e.start ? new Date(e.start * 1000).toISOString().replace("T", " ").slice(0, 19) : "", e.kill == null ? "" : e.kill ? "kill" : "wipe",
        Math.round(e.duration), Math.round(e.eff), (100 * e.overPct).toFixed(1), (100 * e.minMana).toFixed(0), e.hpm.toFixed(2)];
      ["throughput", "manaLimited"].forEach(function (v) { STATS.forEach(function (s) { row.push(e.healing ? e[v][s[0]].toFixed(3) : ""); }); });
      lines.push(row.join(","));
    });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "stat-weights-" + result.player.name.split("-")[0] + ".csv";
    a.click();
  });
})();
