(function () {
  "use strict";

  var STORE_KEY = "sharmaToolTracker.v2";
  var THEME_KEY = "sharmaToolTracker.theme";
  var LAYOUT_KEY = "sharmaToolTracker.layout";
  var SORT_KEY = "sharmaToolTracker.sort";
  var SYNC_URL = "https://sharma-tool-tracker-sync.sharma-crew.workers.dev/state";
  var SYNC_META_KEY = "sharmaToolTracker.syncMeta.v1";
  // Retired seed tools: TT-011 contractor bag, TT-010 M18/M12 Multi-Voltage Charger.
  var RETIRED_SEED_IDS = ["TT-011", "TT-010"];
  var SORT_OPTIONS = [
    ["default", "Default"],
    ["name_az", "Name (A–Z)"],
    ["name_za", "Name (Z–A)"],
    ["purchase_new", "Purchase Date (Newest)"],
    ["release_new", "Release Date (Newest)"],
    ["price_high", "Price (High to Low)"],
    ["price_low", "Price (Low to High)"],
    ["platform", "Platform"],
    ["category", "Category"],
    ["status", "Status"]
  ];
  // Previous catalog names. A saved tool still using one of these gets the sharper seed name.
  // A name someone typed themselves is left alone.
  var PREVIOUS_SEED_NAMES = {
    "TT-001": ["M12 Subcompact Brushless 1/4 in. Hex Impact Driver (Bare Tool)"],
    "TT-002": ["M12 Subcompact Brushless 1/4 in. Hex Impact Driver (Bare Tool)"],
    "TT-003": ["M18 Compact Brushless 1/2 in. Drill/Driver"],
    "TT-004": ["M18 Compact Brushless 1/4 in. Hex Impact Driver"],
    "TT-005": ["M18 HACKZALL Reciprocating Saw"],
    "TT-006": ["M18 LED Work Light"],
    "TT-007": ["M18 Multi-Tool"],
    "TT-012": ["M18 REDLITHIUM XC 5.0Ah Battery Pack"],
    "TT-013": ["M18 REDLITHIUM XC 5.0Ah Battery Pack"],
    "TT-014": ["M18 REDLITHIUM XC 5.0Ah Battery Pack"],
    "TT-015": ["M18 REDLITHIUM XC 5.0Ah Battery Pack"],
    "TT-016": ["M18 Brushless 1 in. SDS-Plus D-Handle Rotary Hammer (Tool-Only)"],
    "TT-017": ["M12 FUEL Compact 2-1/2 in. Band Saw (Tool-Only)"],
    "TT-018": ["M12 Cable Stapler (Bare Tool)"],
    "TT-019": ["8-Ton Hydraulic Knockout Punch Kit (1/2 in. to 2 in.)"],
    "TT-020": ["PACKOUT Crate"],
    "TT-021": ["PACKOUT Crate"],
    "TT-022": ["PACKOUT Crate"],
    "TT-023": ["PACKOUT Crate"],
    "TT-024": ["PACKOUT Crate"],
    "TT-025": ["PACKOUT Crate"],
    "TT-026": ["22 in. PACKOUT Large Tool Box"],
    "TT-027": ["22 in. PACKOUT Large Tool Box"],
    "TT-028": ["PACKOUT Cabinet, Red"],
    "TT-029": ["PACKOUT Large Wall Plate, Black"],
    "TT-030": ["PACKOUT Wall and Floor Mounting Plate"],
    "TT-031": ["PACKOUT Wall and Floor Mounting Plate"],
    "TT-032": ["PACKOUT Wall and Floor Mounting Plate"],
    "TT-033": ["Milwaukee 24 in. REDSTICK Box Level"],
    "TT-034": ["Milwaukee 48 in. REDSTICK Box Level"]
  };
  var STATUSES = {
    available: "Available",
    checked_out: "Checked Out",
    maintenance: "Maintenance",
    missing: "Missing"
  };
  var HOLDER_TYPES = { crew: "Crew Member", van: "Van / Truck", job: "Job Site" };

  var state = {
    tools: [],
    view: "tools",
    detailId: null,
    query: "",
    statusFilter: "all",
    categoryFilter: "all",
    seed: null,
    layout: "list",
    sort: "default",
    expanded: {},
    syncVersion: 0,
    lastSyncedAt: "",
    syncStatus: "syncing", // "synced" | "syncing" | "offline"
    dirty: false,
    deletedIds: {}
  };
  var syncInFlight = false;
  var pushQueued = false;
  var lastPullAt = 0;

  var main = document.getElementById("main");
  var sheet = document.getElementById("sheet");
  var backdrop = document.getElementById("sheetBackdrop");
  var sheetBody = document.getElementById("sheetBody");
  var sheetTitle = document.getElementById("sheetTitle");
  var sheetDone = document.getElementById("sheetDone");
  var sheetCancel = document.getElementById("sheetCancel");
  var toastEl = document.getElementById("toast");
  var sheetAction = null;
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function money(n) {
    if (n == null || n === "" || isNaN(Number(n))) return "";
    return "$" + Number(n).toFixed(2);
  }

  function nowIso() { return new Date().toISOString(); }

  function fmtTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("en-US", {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit"
    });
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.add("hidden"); }, 2200);
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function loadSyncMeta() {
    try {
      var raw = localStorage.getItem(SYNC_META_KEY);
      if (!raw) return null;
      var m = JSON.parse(raw);
      return m && typeof m === "object" ? m : null;
    } catch (e) {
      return null;
    }
  }

  function saveSyncMeta() {
    try {
      localStorage.setItem(SYNC_META_KEY, JSON.stringify({
        version: state.syncVersion || 0,
        lastSyncedAt: state.lastSyncedAt || "",
        dirty: !!state.dirty,
        deletedIds: state.deletedIds || {}
      }));
    } catch (e) {}
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        version: 1,
        savedAt: nowIso(),
        tools: state.tools
      }));
    } catch (e) {}
    saveSyncMeta();
  }

  function save(opts) {
    var localOnly = opts && opts.localOnly;
    if (!localOnly) state.dirty = true;
    saveLocal();
    if (!localOnly) {
      setSyncStatus("syncing");
      schedulePush();
    }
  }

  function loadSaved() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.tools)) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function fmtSyncClock(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }

  function syncBarInnerHtml() {
    var st = state.syncStatus || "syncing";
    var text = "";
    if (st === "syncing") {
      text = "<strong>Live sync</strong> · Syncing…";
    } else if (st === "offline") {
      text = state.dirty
        ? "<strong>Offline</strong> · Saved locally, will sync when back online"
        : "<strong>Offline</strong> · Showing saved tools";
    } else {
      var clk = fmtSyncClock(state.lastSyncedAt);
      text = "<strong>Live sync</strong> · Synced" + (clk ? " " + clk : "");
    }
    return '<div class="sync-bar-left"><span class="sync-dot" aria-hidden="true"></span><span class="sync-bar-text">' + text + '</span></div>' +
      '<button type="button" class="sync-bar-btn" id="syncBarBtn">' + (st === "syncing" ? "Syncing…" : "Refresh") + "</button>";
  }

  function updateSyncUi() {
    var btn = $("syncBtn");
    if (btn) btn.classList.toggle("spinning", state.syncStatus === "syncing");
    var bar = $("syncBar");
    if (bar) {
      bar.className = "sync-bar " + (state.syncStatus || "syncing");
      bar.innerHTML = syncBarInnerHtml();
      var barBtn = $("syncBarBtn");
      if (barBtn) barBtn.addEventListener("click", function () { manualSync(); });
    }
    var setStatus = $("settingsSyncStatus");
    if (setStatus) {
      setStatus.textContent = state.syncStatus === "syncing" ? "Syncing…" : state.syncStatus === "offline" ? "Offline" : "Synced";
    }
    var setLast = $("settingsSyncLast");
    if (setLast) {
      setLast.textContent = state.lastSyncedAt ? fmtTime(state.lastSyncedAt) : "Not yet";
    }
  }

  function setSyncStatus(st) {
    state.syncStatus = st;
    updateSyncUi();
  }

  function isSheetOpen() {
    return sheet && !sheet.classList.contains("hidden");
  }


  // Plain-English tool names (Mr. Sharma, Dec 28, 2026): the name leads with what the tool is.
  // Brand, platform (M12/M18) and line (PACKOUT, HACKZALL, FUEL, REDLITHIUM...) live in the metadata line.
  var CATALOG_NAMES = {
    "TT-001": '1/4" Hex Impact (Subcompact)',
    "TT-002": '1/4" Hex Impact (Subcompact)',
    "TT-003": '1/2" Compact Drill/Driver',
    "TT-004": '1/4" Hex Impact (Compact)',
    "TT-005": "One-Handed Recip Saw",
    "TT-006": "LED Stick Work Light",
    "TT-007": "Oscillating Multi-Tool",
    "TT-008": "4.0Ah XC Battery",
    "TT-009": "2.0Ah Compact Battery",
    "TT-012": "5.0Ah XC Battery",
    "TT-013": "5.0Ah XC Battery",
    "TT-014": "5.0Ah XC Battery",
    "TT-015": "5.0Ah XC Battery",
    "TT-016": '1" SDS-Plus D-Handle Rotary Hammer',
    "TT-017": '2-1/2" Compact Band Saw',
    "TT-018": "Romex Cable Stapler",
    "TT-019": '8-Ton Hydraulic Knockout Kit (1/2"–2")',
    "TT-020": "Stackable Crate",
    "TT-021": "Stackable Crate",
    "TT-022": "Stackable Crate",
    "TT-023": "Stackable Crate",
    "TT-024": "Stackable Crate",
    "TT-025": "Stackable Crate",
    "TT-026": '22" Large Tool Box',
    "TT-027": '22" Large Tool Box',
    "TT-028": "Red Wall-Mount Cabinet",
    "TT-029": "Large Black Wall Plate",
    "TT-030": "Wall & Floor Mounting Plate",
    "TT-031": "Wall & Floor Mounting Plate",
    "TT-032": "Wall & Floor Mounting Plate",
    "TT-033": '24" Box Level',
    "TT-034": '48" Box Level',
    "TT-035": "One-Handed Recip Saw",
    "TT-036": '22" Large Tool Box',
    "TT-037": "Compact Spot Blower",
    "TT-038": '3" Compact Cut-Off Tool',
    "TT-039": "2.0Ah Compact Battery"
  };
  var CATALOG_OLD_NAMES = {
    "TT-001": ['M12 Subcompact 1/4" Hex Impact'],
    "TT-002": ['M12 Subcompact 1/4" Hex Impact'],
    "TT-003": ['M18 Compact 1/2" Drill/Driver'],
    "TT-004": ['M18 Compact 1/4" Hex Impact'],
    "TT-005": ["M18 HACKZALL One-Handed Recip Saw"],
    "TT-006": ["M18 LED Stick Work Light"],
    "TT-007": ["M18 Oscillating Multi-Tool"],
    "TT-008": ["M18 REDLITHIUM XC 4.0Ah Battery"],
    "TT-009": ["M18 REDLITHIUM CP 2.0Ah Battery"],
    "TT-012": ["M18 REDLITHIUM XC 5.0Ah Battery"],
    "TT-013": ["M18 REDLITHIUM XC 5.0Ah Battery"],
    "TT-014": ["M18 REDLITHIUM XC 5.0Ah Battery"],
    "TT-015": ["M18 REDLITHIUM XC 5.0Ah Battery"],
    "TT-016": ['M18 1" SDS-Plus D-Handle Rotary Hammer'],
    "TT-017": ['M12 FUEL 2-1/2" Compact Band Saw'],
    "TT-018": ["M12 Romex Cable Stapler"],
    "TT-019": ['AMZCNC 8-Ton Hydraulic Knockout Kit (1/2"–2")', 'AMZCNC 8-Ton Hydraulic Knockout Kit (1/2"-2")'],
    "TT-033": ['Milwaukee 24" REDSTICK Box Level'],
    "TT-034": ['Milwaukee 48" REDSTICK Box Level'],
    "TT-035": ["M12 HACKZALL One-Handed Recip Saw"],
    "TT-037": ["M12 Compact Spot Blower"],
    "TT-038": ['M12 FUEL 3" Compact Cut-Off Tool']
  };
  var LEADING_BRAND_WORDS = ["milwaukee", "dewalt", "de walt", "klein", "makita", "bosch", "fluke", "greenlee", "ridgid", "hilti", "ryobi", "amzcnc", "knipex", "southwire", "ideal"];
  var LEADING_LINE_WORDS = ["packout", "redlithium", "fuel", "hackzall", "sawzall", "force logic", "redstick", "shockwave", "hole dozer"];
  var LEADING_PLATFORM_WORDS = ["m12", "m18", "m28", "mx fuel"];

  function leadingWordMatch(name, word) {
    var n = String(name || "");
    var re = new RegExp("^\\s*" + word.replace(/\s+/g, "\\s+") + "(?=$|[\\s\\-–—:·,(])", "i");
    return re.test(n) ? n.replace(re, "").replace(/^[\s\-–—:·,]+/, "") : null;
  }

  // Moves leading brand / platform / line words out of a typed name into brand, platform and series when those are blank.
  function normalizeTypedName(name, meta) {
    meta = meta || {};
    var out = String(name || "").trim();
    var moved = [];
    var changed = true;
    while (changed && out) {
      changed = false;
      var groups = [
        { words: LEADING_BRAND_WORDS, field: "brand" },
        { words: LEADING_PLATFORM_WORDS, field: "platform" },
        { words: LEADING_LINE_WORDS, field: "series" }
      ];
      for (var g = 0; g < groups.length && !changed; g++) {
        for (var i = 0; i < groups[g].words.length; i++) {
          var rest = leadingWordMatch(out, groups[g].words[i]);
          if (rest !== null && rest.trim()) {
            var word = out.slice(0, out.length - rest.length).replace(/[\s\-–—:·,]+$/, "").trim();
            var f = groups[g].field;
            if (!meta[f]) meta[f] = word.toUpperCase() === word || f !== "brand" ? word : word;
            if (f !== "brand" && meta[f] && /^m\d+$/i.test(meta[f])) meta[f] = meta[f].toUpperCase();
            moved.push(word);
            out = rest.trim();
            changed = true;
            break;
          }
        }
      }
    }
    return { name: out || String(name || "").trim(), moved: moved };
  }

  function startsWithBrandOrLine(name) {
    var all = LEADING_BRAND_WORDS.concat(LEADING_LINE_WORDS, LEADING_PLATFORM_WORDS);
    for (var i = 0; i < all.length; i++) {
      var rest = leadingWordMatch(name, all[i]);
      if (rest !== null && rest.trim()) return true;
    }
    return false;
  }

  function knownCatalogName(key, value) {
    var v = String(value || "").trim();
    if (!v) return true;
    var list = (CATALOG_OLD_NAMES[key] || []).concat(PREVIOUS_SEED_NAMES[key] || []);
    if (/^PACKOUT /.test(v) || /^M1[28] /.test(v)) return true;
    return list.indexOf(v) !== -1;
  }

  // Returns true when anything changed. Only touches name, groupLabel, and unit counts for the 2.0Ah battery pair.
  function applyCatalogNaming(list) {
    var changed = false;
    (list || []).forEach(function (t) {
      var key = t.tag || t.id;
      var canon = CATALOG_NAMES[key];
      if (canon) {
        if (t.name !== canon && (knownCatalogName(key, t.name) || startsWithBrandOrLine(t.name))) {
          t.name = canon;
          changed = true;
        }
        if (t.groupLabel !== canon && (knownCatalogName(key, t.groupLabel) || startsWithBrandOrLine(t.groupLabel) || (!t.groupLabel && t.name === canon))) {
          t.groupLabel = canon;
          changed = true;
        }
      } else {
        var meta = { brand: t.brand || "", platform: t.platform || "", series: t.series || "" };
        var res = normalizeTypedName(t.name, meta);
        if (res.moved.length && res.name !== t.name) {
          t.name = res.name;
          if (!t.brand && meta.brand) t.brand = meta.brand;
          if (!t.platform && meta.platform) t.platform = meta.platform;
          if (!t.series && meta.series) t.series = meta.series;
          if (!t.groupLabel || t.groupLabel === "" ) t.groupLabel = res.name;
          changed = true;
        }
        if (t.groupLabel && startsWithBrandOrLine(t.groupLabel)) {
          var g2 = normalizeTypedName(t.groupLabel, {});
          if (g2.name !== t.groupLabel) { t.groupLabel = g2.name; changed = true; }
        }
      }
    });
    // Mr. Sharma has 2 of the M18 2.0Ah compact batteries: TT-009 (Unit #1) and TT-039 (Unit #2).
    var pair = (list || []).filter(function (t) { var k = t.tag || t.id; return k === "TT-009" || k === "TT-039"; });
    if (pair.length === 2) {
      pair.forEach(function (t) {
        if (Number(t.unitCount) !== 2) { t.unitCount = 2; changed = true; }
      });
    }
    return changed;
  }

  function ensureSecondBattery(list) {
    if (!state.seed) return false;
    var deleted = state.deletedIds || {};
    if (deleted["TT-039"]) return false;
    var has = (list || []).some(function (t) { return (t.tag || t.id) === "TT-039"; });
    if (has) return false;
    var src = (state.seed.tools || []).filter(function (t) { return (t.tag || t.id) === "TT-039"; })[0];
    if (!src) return false;
    var copy = normalizeTool(clone(src));
    copy.status = "available";
    copy.holder = "";
    copy.holderType = "";
    copy.checkedOutAt = "";
    copy.history = [];
    list.push(copy);
    list.sort(byId);
    return true;
  }

  var catalogPushNeeded = false;
  function reconcileCatalog(list) {
    var a = ensureSecondBattery(list);
    var b = applyCatalogNaming(list);
    if (a || b) catalogPushNeeded = true;
    return list;
  }

  // Verified manufacturer release dates by model number.
  // Used only to fill a blank Release date; a date someone typed is never overwritten.
  var CANONICAL_RELEASE_DATES = {
    "3450-20": "April 2025",
    "3601-20": "August 2023",
    "3650-20": "August 2023",
    "2625-20": "August 2010",
    "2735-20": "August 2011",
    "2626-20": "October 2013",
    "48-11-1850": "November 2014",
    "2613-20": "March 2023",
    "2529-20": "January 2021",
    "2448-20": "June 2022",
    "8-Ton": "January 2022",
    "48-22-8440": "November 2019",
    "48-22-8425": "September 2017",
    "48-22-8445": "June 2022",
    "48-22-8497": "July 2024",
    "48-22-8485": "August 2019",
    "MLBX24": "November 2016",
    "MLBX48": "November 2016",
    "2420-20": "September 2008",
    "0852-20": "August 2021",
    "2522-20": "September 2018"
  };

  function fillReleaseDateFromModel(t) {
    if (!t || (t.releaseDate != null && String(t.releaseDate).trim() !== "")) return false;
    var model = String(t.model || "").trim();
    if (!model) return false;
    var d = CANONICAL_RELEASE_DATES[model] || CANONICAL_RELEASE_DATES[model.toUpperCase()];
    if (!d) return false;
    t.releaseDate = d;
    return true;
  }

  function applySeedRefresh(tools) {
    var list = dropChargers((tools || []).map(normalizeTool));
    if (!state.seed) return list;
    var seedByKey = {};
    var seedByModel = {};
    (state.seed.tools || []).forEach(function (t) {
      seedByKey[t.tag || t.id] = t;
      if (t.model && Array.isArray(t.stats) && t.stats.length && !seedByModel[t.model]) seedByModel[t.model] = t.stats;
    });
    var specFields = ["motorType", "platform", "series", "releaseDate", "purchaseDate", "warranty", "keySpecs"];
    list.forEach(function (t) {
      var key = t.tag || t.id;
      var src = seedByKey[key];
      var stats = src && Array.isArray(src.stats) && src.stats.length ? src.stats : (t.model ? seedByModel[t.model] : null);
      if (stats && stats.length && (!Array.isArray(t.stats) || !t.stats.length)) {
        t.stats = clone(stats);
      }
      if (src) {
        specFields.forEach(function (f) {
          if ((t[f] == null || t[f] === "") && src[f]) t[f] = src[f];
        });
      }
      fillReleaseDateFromModel(t);
    });
    return reconcileCatalog(list);
  }

  function mergeToolLists(localTools, remoteTools, localDeleted, remoteDeleted) {
    var mergedDeleted = {};
    var ld = localDeleted && typeof localDeleted === "object" ? localDeleted : {};
    var rd = remoteDeleted && typeof remoteDeleted === "object" ? remoteDeleted : {};
    Object.keys(ld).forEach(function (id) { mergedDeleted[id] = ld[id]; });
    Object.keys(rd).forEach(function (id) {
      if (!mergedDeleted[id] || String(rd[id]) > String(mergedDeleted[id])) mergedDeleted[id] = rd[id];
    });

    var localMap = {};
    var remoteMap = {};
    var allIds = {};
    (localTools || []).forEach(function (t) {
      var id = t.id || t.tag;
      if (!id) return;
      localMap[id] = normalizeTool(t);
      allIds[id] = true;
    });
    (remoteTools || []).forEach(function (t) {
      var id = t.id || t.tag;
      if (!id) return;
      remoteMap[id] = normalizeTool(t);
      allIds[id] = true;
    });

    var merged = [];
    Object.keys(allIds).forEach(function (id) {
      var l = localMap[id];
      var r = remoteMap[id];
      var winner = null;
      if (l && r) {
        var lu = String(l.updatedAt || "");
        var ru = String(r.updatedAt || "");
        winner = lu > ru ? l : r;
      } else {
        winner = l || r;
      }
      if (!winner) return;
      var delAt = String(mergedDeleted[id] || "");
      var winAt = String(winner.updatedAt || "");
      if (delAt && delAt >= winAt) return;
      merged.push(winner);
    });

    merged.sort(byId);
    return { tools: applySeedRefresh(merged), deletedIds: mergedDeleted };
  }

  function schedulePush() {
    if (syncInFlight) {
      pushQueued = true;
      return;
    }
    pushSync(0);
  }

  function pushSync(attempt) {
    if (syncInFlight && !attempt) {
      pushQueued = true;
      return Promise.resolve();
    }
    syncInFlight = true;
    pushQueued = false;
    setSyncStatus("syncing");
    var payload = JSON.stringify({
      baseVersion: state.syncVersion || 0,
      tools: state.tools,
      deletedIds: state.deletedIds || {}
    });
    return fetch(SYNC_URL, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: payload,
      cache: "no-store"
    })
      .then(function (r) {
        return r.json().then(function (data) { return { status: r.status, data: data }; });
      })
      .then(function (res) {
        if (res.status === 200 && res.data && res.data.ok) {
          state.syncVersion = Number(res.data.version) || (state.syncVersion + 1);
          state.lastSyncedAt = res.data.updatedAt || nowIso();
          state.dirty = false;
          saveLocal();
          setSyncStatus("synced");
          syncInFlight = false;
          if (pushQueued) schedulePush();
          return true;
        }
        if (res.status === 409 && res.data && res.data.current && (attempt || 0) < 3) {
          var cur = res.data.current;
          var merged = mergeToolLists(state.tools, cur.tools, state.deletedIds, cur.deletedIds);
          state.tools = merged.tools;
          state.deletedIds = merged.deletedIds;
          state.syncVersion = Number(cur.version) || state.syncVersion;
          saveLocal();
          if (!isSheetOpen()) render();
          return pushSync((attempt || 0) + 1);
        }
        throw new Error("sync_push_failed");
      })
      .catch(function () {
        syncInFlight = false;
        setSyncStatus("offline");
        return false;
      });
  }

  function pullSync(opts) {
    opts = opts || {};
    var nowMs = Date.now();
    if (!opts.manual && !opts.force && (nowMs - lastPullAt < 2500)) return Promise.resolve(false);
    if (syncInFlight) return Promise.resolve(false);
    lastPullAt = nowMs;
    syncInFlight = true;
    if (opts.manual) setSyncStatus("syncing");
    return fetch(SYNC_URL, { method: "GET", cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("http_" + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!data || !data.ok) throw new Error("bad_sync");
        var remoteVer = Number(data.version) || 0;
        var remoteTools = Array.isArray(data.tools) ? data.tools : null;
        var remoteDeleted = data.deletedIds && typeof data.deletedIds === "object" ? data.deletedIds : {};

        if (remoteVer === 0 || !remoteTools) {
          syncInFlight = false;
          state.syncVersion = 0;
          state.dirty = true;
          return pushSync(0);
        }

        if (state.dirty) {
          var merged = mergeToolLists(state.tools, remoteTools, state.deletedIds, remoteDeleted);
          state.tools = merged.tools;
          state.deletedIds = merged.deletedIds;
          state.syncVersion = remoteVer;
          saveLocal();
          syncInFlight = false;
          if (!isSheetOpen()) render();
          return pushSync(0);
        }

        var changed = remoteVer !== state.syncVersion || opts.force;
        if (changed) {
          state.tools = applySeedRefresh(remoteTools);
          state.deletedIds = remoteDeleted;
          state.syncVersion = remoteVer;
          state.lastSyncedAt = data.updatedAt || nowIso();
          saveLocal();
          if (!isSheetOpen()) {
            // If currently viewing a tool that was deleted on another phone, go back to list
            if (state.view === "detail" && !findTool(state.detailId)) {
              state.view = "tools";
              state.detailId = null;
            }
            render();
          }
        } else {
          state.lastSyncedAt = data.updatedAt || state.lastSyncedAt || nowIso();
          saveSyncMeta();
        }
        syncInFlight = false;
        setSyncStatus("synced");
        if (catalogPushNeeded) {
          catalogPushNeeded = false;
          state.dirty = true;
          saveLocal();
          schedulePush();
        } else if (pushQueued) schedulePush();
        return true;
      })
      .catch(function () {
        syncInFlight = false;
        setSyncStatus("offline");
        return false;
      });
  }

  function manualSync() {
    var p = state.dirty ? pushSync(0) : pullSync({ manual: true, force: true });
    p.then(function (ok) {
      if (ok) toast("Synced");
      else toast("Offline — saved locally");
    });
  }

  function initSyncLoops() {
    setInterval(function () {
      if (document.visibilityState !== "visible") return;
      if (isSheetOpen()) return;
      if (state.dirty) pushSync(0);
      else pullSync({});
    }, 30000);

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        if (state.dirty) pushSync(0);
        else pullSync({});
      }
    });

    window.addEventListener("focus", function () {
      if (state.dirty) pushSync(0);
      else pullSync({});
    });

    window.addEventListener("online", function () {
      if (state.dirty) pushSync(0);
      else pullSync({ force: true });
    });
  }

  function normalizeTool(t) {
    var out = Object.assign({
      id: "", tag: "", name: "", brand: "", model: "", category: "",
      unitNumber: 1, unitCount: 1, unitLabel: "Unit #1",
      groupLabel: "",
      serial: "", price: null, priceNote: "",
      vendor: "", vendorItem: "", url: "", photo: "",
      status: "available", condition: "", notes: "",
      holderType: "", holder: "", checkedOutAt: "",
      motorType: "", platform: "", series: "", releaseDate: "", purchaseDate: "", warranty: "", keySpecs: "",
      stats: [],
      history: [],
      updatedAt: ""
    }, t || {});
    if (!out.id) out.id = out.tag || nextTag();
    if (!out.tag) out.tag = out.id;
    if (!Array.isArray(out.history)) out.history = [];
    if (!Array.isArray(out.stats)) out.stats = [];
    if (!STATUSES[out.status]) out.status = "available";
    if (/^batteries\s*(&|and)\s*chargers?$/i.test(String(out.category || "").trim())) out.category = "Batteries";
    return out;
  }

  // A charger is the retired TT-010, anything filed under a Chargers category,
  // or a tool whose name says it is a charger.
  function isCharger(t) {
    var id = String(t.tag || t.id || "");
    if (RETIRED_SEED_IDS.indexOf(id) !== -1 || RETIRED_SEED_IDS.indexOf(String(t.id || "")) !== -1) return true;
    if (/^chargers?$/i.test(String(t.category || "").trim())) return true;
    return /\bchargers?\b/i.test(String(t.name || ""));
  }

  function dropChargers(list) {
    return list.filter(function (t) { return !isCharger(t); });
  }

  // ---------- Sorting ----------
  var MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  // Reads YYYY-MM-DD, MM/DD/YYYY, "Dec 24, 2026", "December 24 2026", "April 2025", "Dec 2025", "2025".
  // Returns a number (bigger = newer) or null when there is no usable date.
  function parseToolDate(v) {
    var s = String(v == null ? "" : v).trim();
    if (!s) return null;
    var m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 1);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) { var y = +m[3]; if (y < 100) y += 2000; return Date.UTC(y, +m[1] - 1, +m[2]); }
    m = s.match(/^([A-Za-z]{3,9})\.?\s+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(\d{4})$/);
    if (m) {
      var mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
      if (mo != null) return Date.UTC(+m[3], mo, m[2] ? +m[2] : 1);
    }
    m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
    if (m) {
      var mo2 = MONTHS[m[2].slice(0, 3).toLowerCase()];
      if (mo2 != null) return Date.UTC(+m[3], mo2, +m[1]);
    }
    m = s.match(/^(\d{4})$/);
    if (m) return Date.UTC(+m[1], 0, 1);
    var d = Date.parse(s);
    return isNaN(d) ? null : d;
  }

  function priceValue(t) {
    if (t.price == null || t.price === "") return null;
    var n = Number(String(t.price).replace(/[^0-9.]/g, ""));
    return isNaN(n) ? null : n;
  }

  function idNumber(t) {
    var m = String(t.tag || t.id || "").match(/(\d+)$/);
    return m ? parseInt(m[1], 10) : 999999;
  }

  function byId(a, b) {
    var d = idNumber(a) - idNumber(b);
    if (d) return d;
    return String(a.tag || a.id).localeCompare(String(b.tag || b.id));
  }

  function nameOf(t) { return String(t.groupLabel || t.name || ""); }

  function cmpName(a, b) {
    var d = nameOf(a).localeCompare(nameOf(b), "en", { sensitivity: "base", numeric: true });
    if (d) return d;
    return String(a.name || "").localeCompare(String(b.name || ""), "en", { sensitivity: "base", numeric: true });
  }

  function platformRank(t) {
    var p = String(t.platform || "").trim().toUpperCase();
    if (/^M18\b/.test(p) && !/M12/.test(p)) return 0;
    if (/^M12\b/.test(p)) return 1;
    if (/^M18/.test(p)) return 0;
    if (/PACKOUT/.test(p)) return 2;
    return 3; // Hand / Other (REDSTICK, manual hydraulic, blank, anything else)
  }

  function statusRank(t) {
    if (t.status === "available") return 0;
    if (t.status === "checked_out") return 1;
    if (t.status === "maintenance") return 2; // Needs Service
    return 3; // Missing
  }

  // Newest first; items with no date go to the bottom.
  function cmpDateDesc(field) {
    return function (a, b) {
      var da = parseToolDate(a[field]), db = parseToolDate(b[field]);
      if (da == null && db == null) return 0;
      if (da == null) return 1;
      if (db == null) return -1;
      return db - da;
    };
  }

  function cmpPrice(dir) {
    return function (a, b) {
      var pa = priceValue(a), pb = priceValue(b);
      if (pa == null && pb == null) return 0;
      if (pa == null) return 1;
      if (pb == null) return -1;
      return dir === "high" ? pb - pa : pa - pb;
    };
  }

  function toolComparator(mode) {
    return function (a, b) {
      var d = 0;
      if (mode === "name_az") d = cmpName(a, b);
      else if (mode === "name_za") d = -cmpName(a, b);
      else if (mode === "purchase_new") d = cmpDateDesc("purchaseDate")(a, b);
      else if (mode === "release_new") d = cmpDateDesc("releaseDate")(a, b);
      else if (mode === "price_high") d = cmpPrice("high")(a, b);
      else if (mode === "price_low") d = cmpPrice("low")(a, b);
      else if (mode === "platform") d = platformRank(a) - platformRank(b) || cmpName(a, b);
      else if (mode === "category") d = String(a.category || "").localeCompare(String(b.category || ""), "en", { sensitivity: "base" }) || cmpName(a, b);
      else if (mode === "status") d = statusRank(a) - statusRank(b) || cmpName(a, b);
      return d || byId(a, b);
    };
  }

  function currentSort() {
    for (var i = 0; i < SORT_OPTIONS.length; i++) if (SORT_OPTIONS[i][0] === state.sort) return state.sort;
    return "default";
  }

  function sortTools(list) {
    return list.slice().sort(toolComparator(currentSort()));
  }

  function loadSort() {
    try { state.sort = localStorage.getItem(SORT_KEY) || "default"; } catch (e) { state.sort = "default"; }
    state.sort = currentSort();
  }

  function sortLabel(mode) {
    for (var i = 0; i < SORT_OPTIONS.length; i++) if (SORT_OPTIONS[i][0] === mode) return SORT_OPTIONS[i][1];
    return "Default";
  }

  function sortControl() {
    var cur = currentSort();
    var html = '<label class="sort-pill' + (cur !== "default" ? " active" : "") + '" for="sortSelect">' +
      '<svg class="sort-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M7 20l-3-3M7 20l3-3M13 6h8M13 12h6M13 18h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '<span class="sort-text"><span class="sort-k">Sort:</span> ' + esc(sortLabel(cur)) + '</span>' +
      '<svg class="sort-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9l4-4 4 4M8 15l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '<select id="sortSelect" aria-label="Sort by">';
    SORT_OPTIONS.forEach(function (o) {
      html += '<option value="' + o[0] + '"' + (o[0] === cur ? " selected" : "") + ">" + esc(o[1]) + "</option>";
    });
    return html + "</select></label>";
  }

  function toolbarHtml() {
    return '<div class="list-toolbar">' + layoutSwitcher() + sortControl() + "</div>";
  }

  // Group-level value used to order groups in Grouped view.
  function groupSort(groups, order) {
    var mode = currentSort();
    if (mode === "default") {
      return order.slice().sort(function (ka, kb) {
        var a = groups[ka].slice().sort(byId)[0], b = groups[kb].slice().sort(byId)[0];
        return byId(a, b);
      });
    }
    function rep(items) {
      var sorted = items.slice().sort(toolComparator(mode));
      var r = Object.assign({}, sorted[0]);
      if (mode === "purchase_new" || mode === "release_new") {
        var f = mode === "purchase_new" ? "purchaseDate" : "releaseDate";
        var best = null, bestV = null;
        items.forEach(function (t) {
          var v = parseToolDate(t[f]);
          if (v != null && (best == null || v > best)) { best = v; bestV = t[f]; }
        });
        r[f] = bestV || "";
      } else if (mode === "price_high" || mode === "price_low") {
        var prices = items.map(priceValue).filter(function (p) { return p != null; });
        if (!prices.length) r.price = null;
        else r.price = mode === "price_high" ? Math.max.apply(null, prices) : Math.min.apply(null, prices);
      } else if (mode === "status") {
        r.status = items.slice().sort(function (a, b) { return statusRank(a) - statusRank(b); })[0].status;
      }
      r.name = nameOf(sorted[0]);
      r.groupLabel = nameOf(sorted[0]);
      return r;
    }
    var reps = {};
    order.forEach(function (k) { reps[k] = rep(groups[k]); });
    var cmp = toolComparator(mode);
    return order.slice().sort(function (ka, kb) { return cmp(reps[ka], reps[kb]); });
  }

  function nextTag() {
    var max = 0;
    state.tools.forEach(function (t) {
      var m = String(t.tag || t.id || "").match(/(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return "TT-" + String(max + 1).padStart(3, "0");
  }

  function applyTheme(theme) {
    var dark = theme === "dark";
    if (dark) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    try { localStorage.setItem(THEME_KEY, dark ? "dark" : "light"); } catch (e) {}
    var meta = $("themeColor");
    if (meta) meta.setAttribute("content", "#162B5A");
  }

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }

  function findTool(id) {
    for (var i = 0; i < state.tools.length; i++) if (state.tools[i].id === id) return state.tools[i];
    return null;
  }

  function counts() {
    var c = { all: state.tools.length, available: 0, checked_out: 0, maintenance: 0, missing: 0 };
    state.tools.forEach(function (t) { if (c[t.status] != null) c[t.status]++; });
    return c;
  }

  function holderText(t) {
    if (t.status === "checked_out" && t.holder) {
      var kind = HOLDER_TYPES[t.holderType] || "With";
      return kind + ": " + t.holder;
    }
    if (t.status === "maintenance") return "In the shop for maintenance";
    if (t.status === "missing") return "Missing / lost";
    return "At the shop";
  }

  function matchesQuery(t, q) {
    if (!q) return true;
    var hay = [
      t.name, t.brand, t.model, t.serial, t.tag, t.unitLabel, t.category,
      t.holder, t.groupLabel, t.vendor, t.notes, t.condition,
      t.platform, t.series, t.motorType,
      HOLDER_TYPES[t.holderType] || ""
    ].join(" ").toLowerCase();
    return q.split(/\s+/).every(function (part) { return hay.indexOf(part) !== -1; });
  }

  function filteredTools() {
    var q = state.query.trim().toLowerCase();
    return state.tools.filter(function (t) {
      if (state.statusFilter !== "all" && t.status !== state.statusFilter) return false;
      if (state.categoryFilter !== "all" && t.category !== state.categoryFilter) return false;
      return matchesQuery(t, q);
    });
  }

  function categories() {
    var set = {};
    state.tools.forEach(function (t) { if (t.category) set[t.category] = true; });
    return Object.keys(set).sort();
  }

  function photoSrc(t) {
    return t.photo || "assets/sharma-logo.png";
  }

  function unitLine(t) {
    var bits = [t.tag];
    if (t.unitCount > 1 || (t.unitLabel && t.unitLabel !== "Unit #1")) bits.push(t.unitLabel);
    else if (t.unitLabel) bits.push(t.unitLabel);
    return bits.join(" · ");
  }

  // Model number gets its own line so the full part number is never cut off on a phone.
  function modelLine(brand, model) {
    var bits = [];
    if (brand) bits.push(esc(brand));
    if (model) bits.push('Model <span class="model-no">' + esc(model) + "</span>");
    if (!bits.length) return "";
    return '<div class="row-model">' + bits.join(" · ") + "</div>";
  }

  // "Milwaukee · M18 REDLITHIUM CP" / "Milwaukee · M12 FUEL" / "Milwaukee · PACKOUT"
  function brandLineText(t) {
    var bits = [];
    var brand = String(t.brand || "").trim();
    if (brand) bits.push(brand);
    var plat = String(t.platform || "").trim();
    var series = String(t.series || "").trim();
    var line = [];
    if (plat && plat.toLowerCase() !== brand.toLowerCase() && !/^manual hydraulic$/i.test(plat)) line.push(plat);
    if (series && !/^standard$/i.test(series) && series.toLowerCase() !== plat.toLowerCase() && series.toLowerCase() !== brand.toLowerCase()) line.push(series);
    if (line.length) bits.push(line.join(" "));
    return bits;
  }

  function metaLine(t) {
    var bits = brandLineText(t).map(esc);
    if (t.model) bits.push('<span class="model-pair">Model <span class="model-no">' + esc(t.model) + "</span></span>");
    if (!bits.length) return "";
    return '<div class="row-model">' + bits.join(" · ") + "</div>";
  }

  // Brand-aware compact brand mark shown inside each tool card (never in the Sharma header).
  function brandMark(t, extraClass) {
    var brand = String(t.brand || "").trim();
    if (!brand) return "";
    if (/^milwaukee$/i.test(brand)) {
      return '<span class="brand-mark brand-mark-milwaukee' + (extraClass ? " " + extraClass : "") + '" title="Milwaukee"><img src="assets/milwaukee-brand-mark.png" alt="Milwaukee"></span>';
    }
    return '<span class="brand-mark brand-mark-text' + (extraClass ? " " + extraClass : "") + '">' + esc(brand) + "</span>";
  }

  function emptyMessage() {
    if (state.query.trim()) return "No tools match this search.";
    var st = state.statusFilter;
    if (st === "checked_out") return "No tools checked out.";
    if (st === "maintenance") return "No tools in maintenance.";
    if (st === "missing") return "No missing tools.";
    if (st === "available") return "No tools available.";
    if (state.categoryFilter !== "all") return "No tools in " + state.categoryFilter + ".";
    return "No tools yet.";
  }

  function currentLayout() {
    return state.layout === "grid" || state.layout === "grouped" ? state.layout : "list";
  }

  function loadLayout() {
    try {
      var v = localStorage.getItem(LAYOUT_KEY);
      state.layout = (v === "grid" || v === "grouped") ? v : "list";
    } catch (e) { state.layout = "list"; }
  }

  function layoutSwitcher() {
    var cur = currentLayout();
    var opts = [["list", "List"], ["grid", "Grid"], ["grouped", "Grouped"]];
    var html = '<div class="view-seg" role="tablist" aria-label="View">';
    opts.forEach(function (o) {
      html += '<button class="view-seg-btn' + (cur === o[0] ? " active" : "") + '" role="tab" aria-selected="' + (cur === o[0]) + '" data-layout="' + o[0] + '">' + o[1] + "</button>";
    });
    return html + "</div>";
  }

  function gridHtml(list) {
    var html = '<section class="tool-grid">';
    list.forEach(function (t) {
      html += '<button class="gcard" data-open="' + esc(t.id) + '">' +
        '<div class="gphoto"><img src="' + esc(photoSrc(t)) + '" alt="" loading="lazy"></div>' +
        '<div class="gname">' + esc(t.name) + "</div>" +
        '<div class="gfoot"><span class="gmeta">' + esc(t.tag) + "</span>" +
        brandMark(t, "brand-mark-grid") +
        '<span class="badge ' + esc(t.status) + '">' + esc(STATUSES[t.status]) + "</span></div>" +
        "</button>";
    });
    return html + "</section>";
  }

  function groupKey(t) {
    return (t.brand || "") + "|" + (t.model || "") + "|" + (t.groupLabel || t.name || "");
  }

  function groupedHtml(list) {
    var order = [];
    var groups = {};
    list.forEach(function (t) {
      var k = groupKey(t);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(t);
    });
    order = groupSort(groups, order);
    var html = '<section class="tool-groups">';
    order.forEach(function (k, i) {
      var items = groups[k].slice().sort(toolComparator(currentSort()));
      var first = items[0];
      var open = !!state.expanded[k] || !!state.query.trim();
      var avail = items.filter(function (t) { return t.status === "available"; }).length;
      var gid = "grp" + i;
      html += '<div class="group' + (open ? " open" : "") + '">' +
        '<button class="group-head" data-group="' + esc(k) + '" aria-expanded="' + open + '" aria-controls="' + gid + '">' +
        '<img class="thumb" src="' + esc(photoSrc(first)) + '" alt="">' +
        '<div class="row-main"><div class="row-title">' + esc(first.groupLabel || first.name) + "</div>" +
        '<div class="row-meta row-meta-brand">' + brandMark(first) + "</div>" +
        metaLine(first) +
        '<div class="row-meta">' + avail + " of " + items.length + " available</div></div>" +
        '<div class="row-side"><span class="count-badge">' + items.length + (items.length === 1 ? " unit" : " units") + '</span><span class="chev group-chev">›</span></div>' +
        "</button>";
      if (open) {
        html += '<div class="group-units" id="' + gid + '">';
        items.forEach(function (t) {
          html += '<button class="row unit-row" data-open="' + esc(t.id) + '">' +
            '<div class="row-main"><div class="row-title unit-title">' + esc(t.tag) + (t.unitLabel ? " · " + esc(t.unitLabel) : "") + "</div>" +
            '<div class="row-meta">' + esc(holderText(t)) + "</div></div>" +
            '<div class="row-side"><span class="badge ' + esc(t.status) + '">' + esc(STATUSES[t.status]) + '</span><span class="chev">›</span></div>' +
            "</button>";
        });
        html += "</div>";
      }
      html += "</div>";
    });
    return html + "</section>";
  }

  function renderTools() {
    var c = counts();
    var pills = [
      ["all", "Total", c.all],
      ["available", "Available", c.available],
      ["checked_out", "Checked Out", c.checked_out],
      ["maintenance", "Maintenance", c.maintenance],
      ["missing", "Missing", c.missing]
    ];
    var html = '<div class="sync-bar ' + esc(state.syncStatus || "syncing") + '" id="syncBar">' + syncBarInnerHtml() + "</div>";
    html += '<div class="pills" role="tablist" aria-label="Filter by status">';
    pills.forEach(function (p) {
      html += '<button class="pill' + (state.statusFilter === p[0] ? " active" : "") + '" data-status="' + p[0] + '" data-filter="' + p[0] + '">' +
        '<span class="n">' + p[2] + '</span><span class="l">' + p[1] + "</span></button>";
    });
    html += "</div>";

    html += '<div class="search-wrap">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
      '<input class="search" id="searchInput" type="search" placeholder="Search tools, serial, crew, van, job" value="' + esc(state.query) + '" autocomplete="off" enterkeyhint="search">' +
      (state.query ? '<button class="clear-search" id="clearSearch" aria-label="Clear search">×</button>' : "") +
      "</div>";

    var cats = categories();
    html += '<div class="chips-wrap" id="chipsWrap"><div class="chips" id="catChips">';
    html += '<button class="chip' + (state.categoryFilter === "all" ? " active" : "") + '" data-cat="all">All categories</button>';
    cats.forEach(function (cat) {
      html += '<button class="chip' + (state.categoryFilter === cat ? " active" : "") + '" data-cat="' + esc(cat) + '">' + esc(cat) + "</button>";
    });
    html += "</div></div>";

    html += toolbarHtml();

    var list = sortTools(filteredTools());
    if (!list.length) {
      html += '<div class="empty">' + esc(emptyMessage()) + "</div>";
      main.innerHTML = html;
      bindTools();
      return;
    }

    var layout = currentLayout();
    if (layout === "grid") {
      main.innerHTML = html + gridHtml(list);
      bindTools();
      return;
    }
    if (layout === "grouped") {
      main.innerHTML = html + groupedHtml(list);
      bindTools();
      return;
    }

    html += '<section class="tool-list">';
    list.forEach(function (t) {
      html += '<button class="row" data-open="' + esc(t.id) + '">' +
        '<img class="thumb" src="' + esc(photoSrc(t)) + '" alt="">' +
        '<div class="row-main"><div class="row-title">' + esc(t.name) + motorBadge(t) + "</div>" +
        '<div class="row-meta row-meta-brand"><span>' + esc(unitLine(t)) + "</span>" + brandMark(t) + "</div>" +
        metaLine(t) +
        '<div class="row-meta">' + esc(holderText(t)) + "</div></div>" +
        '<div class="row-side"><span class="badge ' + esc(t.status) + '">' + esc(STATUSES[t.status]) + '</span><span class="chev">›</span></div>' +
        "</button>";
    });
    html += "</section>";

    main.innerHTML = html;
    bindTools();
  }

  function bindTools() {
    var sbb = $("syncBarBtn");
    if (sbb) sbb.addEventListener("click", function () { manualSync(); });
    main.querySelectorAll("[data-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var f = btn.getAttribute("data-filter");
        state.statusFilter = state.statusFilter === f ? "all" : f;
        if (f === "all") state.statusFilter = "all";
        render();
      });
    });
    main.querySelectorAll("[data-cat]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.categoryFilter = btn.getAttribute("data-cat");
        render();
      });
    });
    main.querySelectorAll("[data-open]").forEach(function (btn) {
      btn.addEventListener("click", function () { openDetail(btn.getAttribute("data-open")); });
    });
    main.querySelectorAll("[data-layout]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.layout = btn.getAttribute("data-layout");
        try { localStorage.setItem(LAYOUT_KEY, state.layout); } catch (e) {}
        renderTools();
      });
    });
    main.querySelectorAll("[data-group]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var k = btn.getAttribute("data-group");
        state.expanded[k] = !state.expanded[k];
        renderTools();
      });
    });
    var chipsEl = $("catChips");
    var chipsWrap = $("chipsWrap");
    if (chipsEl && chipsWrap) {
      var updateFade = function () {
        var atEnd = chipsEl.scrollLeft + chipsEl.clientWidth >= chipsEl.scrollWidth - 2;
        chipsWrap.classList.toggle("at-end", atEnd);
      };
      chipsEl.addEventListener("scroll", updateFade, { passive: true });
      updateFade();
      var activeChip = chipsEl.querySelector(".chip.active");
      if (activeChip && activeChip.offsetLeft + activeChip.offsetWidth > chipsEl.clientWidth) {
        chipsEl.scrollLeft = activeChip.offsetLeft - 16;
        updateFade();
      }
    }
    var search = $("searchInput");
    if (search) {
      search.addEventListener("input", function () {
        state.query = search.value;
        var pos = search.selectionStart;
        renderTools();
        var again = $("searchInput");
        if (again) {
          again.focus();
          try { again.setSelectionRange(pos, pos); } catch (e) {}
        }
      });
    }
    var sortSel = $("sortSelect");
    if (sortSel) {
      sortSel.addEventListener("change", function () {
        state.sort = sortSel.value;
        state.sort = currentSort();
        try { localStorage.setItem(SORT_KEY, state.sort); } catch (e) {}
        renderTools();
      });
    }
    var clear = $("clearSearch");
    if (clear) clear.addEventListener("click", function () { state.query = ""; render(); });
  }

  function openDetail(id) {
    state.view = "detail";
    state.detailId = id;
    render();
    window.scrollTo(0, 0);
  }

  function renderDetail() {
    var t = findTool(state.detailId);
    if (!t) { state.view = "tools"; renderTools(); return; }
    var html = '<div class="detail-hero">' +
      '<img src="' + esc(photoSrc(t)) + '" alt="">' +
      '<div><div class="detail-name">' + esc(t.name) + "</div>" +
      '<div class="detail-sub detail-brand-line"><span>' + brandLineText(t).map(esc).join(" · ") + (t.model ? (brandLineText(t).length ? " · " : "") + 'Model <span class="model-no">' + esc(t.model) + "</span>" : "") + "</span></div>" +
      '<div class="detail-sub">' + esc(t.tag) + " · " + esc(t.unitLabel || "") + "</div>" +
      '<div class="detail-status-line" style="margin-top:8px"><span class="badge ' + esc(t.status) + '">' + esc(STATUSES[t.status]) + "</span>" + brandMark(t, "brand-mark-detail") + "</div></div></div>";

    html += '<div class="actions">';
    if (t.status === "checked_out") {
      html += '<button class="btn good" id="checkInBtn">Check In</button>';
      html += '<button class="btn" id="moveBtn">Move</button>';
    } else {
      html += '<button class="btn primary" id="checkOutBtn">Check Out</button>';
      html += '<button class="btn" id="editBtn">Edit</button>';
    }
    html += "</div>";
    if (t.status === "checked_out") {
      html += '<button class="btn block" id="editBtn" style="margin-bottom:12px">Edit</button>';
    }

    html += '<div class="list">';
    html += kv("Where it is", holderText(t));
    if (t.checkedOutAt) html += kv("Checked out", fmtTime(t.checkedOutAt));
    html += kv("Serial number", t.serial || "Not entered");
    html += kv("Category", t.category || "—");
    html += "</div>";
    html += statsGrid(t);
    html += specsCard(t);
    html += '<div class="list">';
    if (t.price != null && t.price !== "") html += kv("Purchase price", money(t.price));
    if (t.priceNote) html += kv("Price note", t.priceNote);
    if (t.url) html += '<div class="kv"><span class="k">Product link</span><span class="v"><a href="' + esc(t.url) + '" target="_blank" rel="noopener">' + esc(t.vendor || "Open link") + "</a></span></div>";
    html += kv("Condition", t.condition || "Not entered");
    html += kv("Notes", t.notes || "—");
    html += "</div>";

    html += '<div class="actions">' +
      '<button class="btn" id="dupBtn">Duplicate</button>' +
      '<button class="btn danger" id="delBtn">Delete</button>' +
      "</div>";

    html += '<div class="section-label">History</div>';
    html += '<div class="history">';
    var hist = (t.history || []).slice().reverse();
    if (!hist.length) html += '<div class="h-item"><div class="h-note">No check-out or check-in yet.</div></div>';
    hist.forEach(function (h) {
      html += '<div class="h-item"><div class="h-top"><span>' + esc(h.label || h.action) + '</span><span class="h-time">' + esc(fmtTime(h.at)) + "</span></div>";
      if (h.detail) html += '<div class="h-note">' + esc(h.detail) + "</div>";
      if (h.note) html += '<div class="h-note">Note: ' + esc(h.note) + "</div>";
      html += "</div>";
    });
    html += "</div>";

    html += '<div class="section-label">Status</div><div class="list">';
    html += '<button class="set-row" id="maintBtn"><span>' + (t.status === "maintenance" ? "Mark available" : "Mark maintenance") + '</span><span class="chev">›</span></button>';
    html += '<button class="set-row" id="missBtn"><span>' + (t.status === "missing" ? "Mark found / available" : "Mark missing / lost") + '</span><span class="chev">›</span></button>';
    html += "</div>";

    main.innerHTML = html;

    var co = $("checkOutBtn");
    if (co) co.addEventListener("click", function () { openCheckout(t.id, false); });
    var mv = $("moveBtn");
    if (mv) mv.addEventListener("click", function () { openCheckout(t.id, true); });
    var ci = $("checkInBtn");
    if (ci) ci.addEventListener("click", function () { checkIn(t.id); });
    var ed = $("editBtn");
    if (ed) ed.addEventListener("click", function () { openEditor(t.id, false); });
    $("dupBtn").addEventListener("click", function () { duplicateTool(t.id); });
    $("delBtn").addEventListener("click", function () { deleteTool(t.id); });
    $("maintBtn").addEventListener("click", function () { toggleFlag(t.id, "maintenance"); });
    $("missBtn").addEventListener("click", function () { toggleFlag(t.id, "missing"); });
  }


  function motorBadge(t) {
    var m = t.motorType || "";
    if (m !== "Brushless" && m !== "Brushed") return "";
    return ' <span class="motor-badge ' + m.toLowerCase() + '">' + esc(m) + "</span>";
  }

  function specValue(v) {
    return v == null || v === "" ? "—" : v;
  }

  function statsGrid(t) {
    var stats = Array.isArray(t.stats) ? t.stats.filter(function (x) { return x && x.label && x.value != null && x.value !== ""; }) : [];
    if (!stats.length) return "";
    var html = '<div class="section-label">Tool Stats</div><div class="stat-grid">';
    stats.forEach(function (x) {
      html += '<div class="stat-tile"><div class="stat-label">' + esc(x.label) + '</div><div class="stat-value">' + esc(x.value) + "</div></div>";
    });
    html += "</div>";
    return html;
  }

  function specsCard(t) {
    var motor = t.motorType || "";
    var motorHtml = (motor === "Brushless" || motor === "Brushed")
      ? '<span class="motor-badge ' + motor.toLowerCase() + '">' + esc(motor) + "</span>"
      : esc(specValue(motor));
    var platform = [t.platform, t.series].filter(function (x) { return x; }).join(" · ");
    var html = '<div class="section-label">Specifications</div><div class="list specs">';
    html += '<div class="kv"><span class="k">Motor type</span><span class="v">' + motorHtml + "</span></div>";
    html += kv("Platform / series", specValue(platform));
    html += kv("Release date", specValue(t.releaseDate));
    html += kv("Purchase date", specValue(t.purchaseDate));
    html += kv("Warranty", specValue(t.warranty));
    html += kv("Price", t.price != null && t.price !== "" ? money(t.price) : "—");
    html += "</div>";
    return html;
  }

  function kv(k, v) {
    return '<div class="kv"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + "</span></div>";
  }

  function pushHistory(t, action, label, detail, note) {
    t.history = t.history || [];
    t.history.push({ at: nowIso(), action: action, label: label, detail: detail || "", note: note || "" });
  }

  function checkIn(id) {
    var t = findTool(id);
    if (!t) return;
    var was = t.holder ? ((HOLDER_TYPES[t.holderType] || "") + " " + t.holder).trim() : "";
    t.status = "available";
    t.holder = "";
    t.holderType = "";
    t.checkedOutAt = "";
    pushHistory(t, "check_in", "Checked in to shop", was ? "Returned from " + was : "Returned to shop", "");
    t.updatedAt = nowIso();
    save();
    render();
    toast("Checked in");
  }

  function toggleFlag(id, flag) {
    var t = findTool(id);
    if (!t) return;
    if (t.status === flag) {
      t.status = "available";
      pushHistory(t, "status", "Marked available", "", "");
    } else {
      if (t.status === "checked_out") {
        t.holder = "";
        t.holderType = "";
        t.checkedOutAt = "";
      }
      t.status = flag;
      pushHistory(t, "status", flag === "maintenance" ? "Marked maintenance" : "Marked missing / lost", "", "");
    }
    t.updatedAt = nowIso();
    save();
    render();
  }

  function duplicateTool(id) {
    var t = findTool(id);
    if (!t) return;
    var copy = clone(t);
    var tag = nextTag();
    copy.id = tag;
    copy.tag = tag;
    copy.serial = "";
    copy.status = "available";
    copy.holder = "";
    copy.holderType = "";
    copy.checkedOutAt = "";
    copy.history = [];
    var siblings = state.tools.filter(function (x) { return x.name === t.name && x.model === t.model; });
    copy.unitNumber = siblings.length + 1;
    copy.unitCount = siblings.length + 1;
    copy.unitLabel = "Unit #" + copy.unitNumber;
    var dupTs = nowIso();
    siblings.forEach(function (s) { s.unitCount = copy.unitCount; s.updatedAt = dupTs; });
    copy.updatedAt = dupTs;
    delete state.deletedIds[copy.id];
    state.tools.push(copy);
    save();
    openDetail(copy.id);
    toast("Copied as " + tag);
  }

  function deleteTool(id) {
    var t = findTool(id);
    if (!t) return;
    if (!window.confirm("Delete " + t.tag + " " + t.name + "? This cannot be undone.")) return;
    state.tools = state.tools.filter(function (x) { return x.id !== id; });
    state.deletedIds[id] = nowIso();
    save();
    state.view = "tools";
    state.detailId = null;
    render();
    toast("Deleted");
  }

  function openSheet(title, bodyHtml, doneLabel, onDone) {
    sheetTitle.textContent = title;
    sheetBody.innerHTML = bodyHtml;
    sheetDone.textContent = doneLabel || "Done";
    sheetAction = onDone || null;
    sheetDone.style.visibility = onDone ? "visible" : "hidden";
    sheet.classList.remove("hidden");
    backdrop.classList.remove("hidden");
  }

  function closeSheet() {
    sheet.classList.add("hidden");
    backdrop.classList.add("hidden");
    sheetAction = null;
  }

  function openCheckout(id, moving) {
    var t = findTool(id);
    if (!t) return;
    var type = t.holderType || "crew";
    var html = '<p class="note">' + esc(t.tag) + " · " + esc(t.name) + " · " + esc(t.unitLabel || "") + "</p>";
    html += '<div class="choice" id="holderChoice">' +
      '<button type="button" data-ht="crew"' + (type === "crew" ? ' class="active"' : "") + ">Crew Member</button>" +
      '<button type="button" data-ht="van"' + (type === "van" ? ' class="active"' : "") + ">Van / Truck</button>" +
      '<button type="button" data-ht="job"' + (type === "job" ? ' class="active"' : "") + ">Job Site</button>" +
      "</div>";
    html += '<div class="field"><label for="holderName" id="holderLabel">Crew member name</label>' +
      '<input id="holderName" type="text" autocomplete="off" placeholder="Name" value="' + esc(moving ? (t.holder || "") : "") + '"></div>';
    html += '<div class="field"><label for="checkoutNote">Note (optional)</label>' +
      '<textarea id="checkoutNote" placeholder="Optional note"></textarea></div>';
    openSheet(moving ? "Move Tool" : "Check Out", html, moving ? "Move" : "Done", function () {
      var active = sheetBody.querySelector("#holderChoice button.active");
      var ht = active ? active.getAttribute("data-ht") : "crew";
      var name = ($("holderName").value || "").trim();
      var note = ($("checkoutNote").value || "").trim();
      if (!name) {
        toast("Enter a name");
        $("holderName").focus();
        return;
      }
      var tool = findTool(id);
      tool.status = "checked_out";
      tool.holderType = ht;
      tool.holder = name;
      tool.checkedOutAt = nowIso();
      var detail = (HOLDER_TYPES[ht] || "") + ": " + name;
      pushHistory(tool, moving ? "move" : "check_out", moving ? "Moved" : "Checked out", detail, note);
      tool.updatedAt = nowIso();
      save();
      closeSheet();
      render();
      toast(moving ? "Moved" : "Checked out");
    });
    sheetBody.querySelectorAll("#holderChoice button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        sheetBody.querySelectorAll("#holderChoice button").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        var ht = btn.getAttribute("data-ht");
        $("holderLabel").textContent = ht === "van" ? "Van / truck" : ht === "job" ? "Job site" : "Crew member name";
      });
    });
    setTimeout(function () { var el = $("holderName"); if (el) el.focus(); }, 50);
  }

  function compressImage(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 900;
        var w = img.width, h = img.height;
        var scale = Math.min(1, max / Math.max(w, h));
        var cw = Math.round(w * scale), ch = Math.round(h * scale);
        var canvas = document.createElement("canvas");
        canvas.width = cw; canvas.height = ch;
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        cb(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = function () { toast("Could not read that photo"); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function openEditor(id, isNew) {
    var t = isNew ? normalizeTool({ id: nextTag(), tag: "" }) : clone(findTool(id));
    if (isNew) t.tag = t.id;
    var html = "";
    html += '<div class="field"><label for="fName">Tool name</label><input id="fName" value="' + esc(t.name) + '" placeholder="What the tool is, e.g. Compact Spot Blower"></div>' +
      '<p class="note field-hint">Start with what the tool is. Put the brand, M12/M18, and line (PACKOUT, FUEL…) in the Brand, Platform, and Series boxes; if typed at the start of the name they are moved there.</p>';
    html += '<div class="field-row"><div class="field"><label for="fBrand">Brand</label><input id="fBrand" value="' + esc(t.brand) + '"></div>' +
      '<div class="field"><label for="fModel">Model</label><input id="fModel" value="' + esc(t.model) + '"></div></div>';
    html += '<div class="field-row"><div class="field"><label for="fCat">Category</label><input id="fCat" value="' + esc(t.category) + '" placeholder="Category"></div>' +
      '<div class="field"><label for="fSerial">Serial number</label><input id="fSerial" value="' + esc(t.serial) + '"></div></div>';
    html += '<div class="field-row"><div class="field"><label for="fPrice">Purchase price</label><input id="fPrice" inputmode="decimal" value="' + esc(t.price == null ? "" : t.price) + '"></div>' +
      '<div class="field"><label for="fStatus">Status</label><select id="fStatus">' +
      Object.keys(STATUSES).map(function (s) { return '<option value="' + s + '"' + (t.status === s ? " selected" : "") + ">" + STATUSES[s] + "</option>"; }).join("") +
      "</select></div></div>";
    if (isNew) {
      html += '<div class="field"><label for="fQty">Add multiple units</label><input id="fQty" type="number" min="1" max="50" value="1"></div>';
      html += '<p class="note">Each unit gets its own tag so it can be checked out separately.</p>';
    }
    html += '<div class="field"><label for="fUrl">Product link</label><input id="fUrl" type="url" value="' + esc(t.url) + '" placeholder="https://"></div>';
    html += '<div class="field"><label for="fCond">Condition notes</label><input id="fCond" value="' + esc(t.condition) + '"></div>';
    html += '<div class="field"><label for="fNotes">Notes</label><textarea id="fNotes">' + esc(t.notes) + "</textarea></div>";
    html += '<div class="field-row"><div class="field"><label for="fMotor">Motor type</label><input id="fMotor" value="' + esc(t.motorType || "") + '" placeholder="Brushless or Brushed"></div>' +
      '<div class="field"><label for="fPlatform">Platform</label><input id="fPlatform" value="' + esc(t.platform || "") + '" placeholder="M18, PACKOUT…"></div></div>';
    html += '<div class="field"><label for="fSeries">Series</label><input id="fSeries" value="' + esc(t.series || "") + '" placeholder="FUEL, REDSTICK…"></div>';
    html += '<div class="field-row"><div class="field"><label for="fRelease">Release date</label><input id="fRelease" value="' + esc(t.releaseDate || "") + '" placeholder="Month Year"></div>' +
      '<div class="field"><label for="fPurchase">Purchase date</label><input id="fPurchase" value="' + esc(t.purchaseDate || "") + '" placeholder="Dec 27, 2026"></div></div>';
    html += '<div class="field"><label for="fWarranty">Warranty</label><input id="fWarranty" value="' + esc(t.warranty || "") + '"></div>';
    html += '<div class="field"><label for="fKeySpecs">Key specs</label><input id="fKeySpecs" value="' + esc(t.keySpecs || "") + '"></div>';
    html += '<div class="field"><label>Photo</label><div class="photo-pick"><img id="fPhotoPrev" src="' + esc(t.photo || "assets/sharma-logo.png") + '" alt="">' +
      '<button type="button" class="btn" id="fPhotoBtn">Choose photo</button></div>' +
      '<input type="hidden" id="fPhoto" value="' + esc(t.photo || "") + '"></div>';

    openSheet(isNew ? "Add Tool" : "Edit Tool", html, "Save", function () {
      var typedMeta = {
        brand: ($("fBrand").value || "").trim(),
        platform: ($("fPlatform").value || "").trim(),
        series: ($("fSeries").value || "").trim()
      };
      var nameRes = normalizeTypedName(($("fName").value || "").trim(), typedMeta);
      var name = nameRes.name;
      if (nameRes.moved.length) {
        $("fBrand").value = typedMeta.brand;
        $("fPlatform").value = typedMeta.platform;
        $("fSeries").value = typedMeta.series;
      }
      if (!name) { toast("Enter a tool name"); return; }
      var qty = 1;
      if (isNew) qty = Math.max(1, Math.min(50, parseInt($("fQty").value, 10) || 1));
      var priceRaw = ($("fPrice").value || "").trim();
      var price = priceRaw === "" ? null : Number(priceRaw.replace(/[^0-9.]/g, ""));
      if (price != null && isNaN(price)) price = null;
      var patch = {
        name: name,
        brand: ($("fBrand").value || "").trim(),
        model: ($("fModel").value || "").trim(),
        category: ($("fCat").value || "").trim(),
        serial: ($("fSerial").value || "").trim(),
        price: price,
        status: $("fStatus").value,
        url: ($("fUrl").value || "").trim(),
        condition: ($("fCond").value || "").trim(),
        notes: ($("fNotes").value || "").trim(),
        photo: $("fPhoto").value || "",
        motorType: ($("fMotor").value || "").trim(),
        platform: ($("fPlatform").value || "").trim(),
        series: ($("fSeries").value || "").trim(),
        releaseDate: ($("fRelease").value || "").trim(),
        purchaseDate: ($("fPurchase").value || "").trim(),
        warranty: ($("fWarranty").value || "").trim(),
        keySpecs: ($("fKeySpecs").value || "").trim()
      };
      if (patch.status !== "checked_out") {
        patch.holder = "";
        patch.holderType = "";
        patch.checkedOutAt = "";
      }
      if (isNew) {
        var created = [];
        for (var i = 1; i <= qty; i++) {
          var tag = nextTag();
          var item = normalizeTool(Object.assign({}, patch, {
            id: tag, tag: tag,
            unitNumber: i, unitCount: qty, unitLabel: "Unit #" + i,
            groupLabel: name,
            history: [],
            updatedAt: nowIso()
          }));
          delete state.deletedIds[item.id];
          state.tools.push(item);
          created.push(item);
        }
        save();
        closeSheet();
        if (created.length === 1) openDetail(created[0].id);
        else { state.view = "tools"; render(); }
        toast(qty === 1 ? "Tool added" : qty + " units added");
      } else {
        var live = findTool(id);
        var oldName = live.name;
        Object.assign(live, patch);
        if (!live.groupLabel || live.groupLabel === oldName) live.groupLabel = name;
        live.updatedAt = nowIso();
        save();
        closeSheet();
        render();
        toast("Saved");
      }
    });

    $("fPhotoBtn").addEventListener("click", function () { $("photoFile").click(); });
  }

  function renderSettings() {
    var theme = currentTheme();
    var html = '<div class="section-label">Appearance</div>';
    html += '<div class="settings-group"><div class="set-row"><span>Light / Dark</span><div class="seg" id="themeSeg">' +
      '<button type="button" data-theme-set="light"' + (theme === "light" ? ' class="active"' : "") + ">Light</button>" +
      '<button type="button" data-theme-set="dark"' + (theme === "dark" ? ' class="active"' : "") + ">Dark</button>" +
      "</div></div></div>";

    html += '<div class="section-label">Live Sync</div><div class="settings-group">';
    html += '<div class="set-row"><span>Shared sync</span><span class="hint" id="settingsSyncStatus">' +
      (state.syncStatus === "syncing" ? "Syncing…" : state.syncStatus === "offline" ? "Offline" : "Synced") + "</span></div>";
    html += '<div class="set-row"><span>Last synced</span><span class="hint" id="settingsSyncLast">' +
      esc(state.lastSyncedAt ? fmtTime(state.lastSyncedAt) : "Not yet") + "</span></div>";
    html += '<button class="set-row" id="settingsSyncNow"><span>Sync now</span><span class="chev">›</span></button>';
    html += "</div>";
    html += '<p class="note">Check-outs, returns, notes, and edits sync automatically across all crew phones. Works offline and syncs as soon as signal returns.</p>';

    html += '<div class="section-label">Backup</div><div class="settings-group">';
    html += '<button class="set-row" id="exportJson"><span>Export JSON backup</span><span class="chev">›</span></button>';
    html += '<button class="set-row" id="exportCsv"><span>Export CSV spreadsheet</span><span class="chev">›</span></button>';
    html += '<button class="set-row" id="importJson"><span>Import JSON restore</span><span class="chev">›</span></button>';
    html += '<button class="set-row" id="resetSeed"><span class="danger-text">Reset to starting inventory</span><span class="chev">›</span></button>';
    html += "</div>";
    html += '<p class="note">Starting inventory is the tools Sanjay added. Reset replaces the current list with that starting list.</p>';
    html += '<div class="section-label">About</div><div class="settings-group">';
    html += '<div class="set-row"><span>Tools tracked</span><span class="hint">' + state.tools.length + "</span></div>";
    html += '<div class="set-row"><span>App</span><span class="hint">Tool Tracker</span></div>';
    html += "</div>";
    main.innerHTML = html;

    main.querySelectorAll("[data-theme-set]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyTheme(btn.getAttribute("data-theme-set"));
        renderSettings();
      });
    });
    $("settingsSyncNow").addEventListener("click", manualSync);
    $("exportJson").addEventListener("click", exportJson);
    $("exportCsv").addEventListener("click", exportCsv);
    $("importJson").addEventListener("click", function () { $("importFile").click(); });
    $("resetSeed").addEventListener("click", resetSeed);
  }

  function download(filename, text, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function exportJson() {
    download("tool-tracker-backup.json", JSON.stringify({
      app: "Sharma Tool Tracker",
      exportedAt: nowIso(),
      tools: state.tools
    }, null, 2), "application/json");
    toast("Backup exported");
  }

  function csvCell(v) {
    var s = v == null ? "" : String(v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    var headers = ["Tag", "Unit", "Name", "Brand", "Model", "Category", "Serial", "Status", "Held by type", "Held by", "Checked out at", "Price", "Vendor", "Link", "Condition", "Notes"];
    var lines = [headers.map(csvCell).join(",")];
    state.tools.forEach(function (t) {
      lines.push([
        t.tag, t.unitLabel, t.name, t.brand, t.model, t.category, t.serial,
        STATUSES[t.status] || t.status, HOLDER_TYPES[t.holderType] || "", t.holder,
        t.checkedOutAt, t.price == null ? "" : t.price, t.vendor, t.url, t.condition, t.notes
      ].map(csvCell).join(","));
    });
    download("tool-tracker.csv", lines.join("\n"), "text/csv");
    toast("Spreadsheet exported");
  }

  function importJsonFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        var tools = Array.isArray(data) ? data : data.tools;
        if (!Array.isArray(tools)) throw new Error("bad");
        var impTs = nowIso();
        state.tools = dropChargers(tools.map(normalizeTool));
        state.tools.forEach(function (t) { t.updatedAt = impTs; });
        state.deletedIds = {};
        save();
        state.view = "tools";
        render();
        toast("Backup restored");
      } catch (e) {
        toast("That file could not be read");
      }
    };
    reader.readAsText(file);
  }

  function resetSeed() {
    if (!state.seed) { toast("Starting inventory is not loaded"); return; }
    if (!window.confirm("Reset to the starting inventory? Current check-outs and edits will be replaced.")) return;
    var rstTs = nowIso();
    state.tools = dropChargers(clone(state.seed.tools).map(normalizeTool));
    state.tools.forEach(function (t) { t.updatedAt = rstTs; });
    state.deletedIds = {};
    save();
    state.view = "tools";
    state.statusFilter = "all";
    state.categoryFilter = "all";
    state.query = "";
    render();
    toast("Reset to starting inventory");
  }

  function setChrome() {
    var back = $("backBtn");
    var add = $("addBtn");
    var title = $("pageTitle");
    var sub = $("pageSub");
    if (state.view === "detail") {
      back.classList.remove("hidden");
      add.classList.add("hidden");
      var t = findTool(state.detailId);
      title.textContent = t ? t.tag : "Tool";
      sub.textContent = t ? (t.unitLabel || "Tool details") : "Tool details";
    } else if (state.view === "settings") {
      back.classList.add("hidden");
      add.classList.add("hidden");
      title.textContent = "Settings";
      sub.textContent = "Tool Tracker";
    } else {
      back.classList.add("hidden");
      add.classList.remove("hidden");
      title.textContent = "Tool Tracker";
      sub.textContent = "Sharma Electric & HVAC";
    }
    $("tabTools").classList.toggle("active", state.view !== "settings");
    $("tabSettings").classList.toggle("active", state.view === "settings");
  }

  function render() {
    setChrome();
    if (state.view === "detail") renderDetail();
    else if (state.view === "settings") renderSettings();
    else renderTools();
  }

  function bindChrome() {
    $("backBtn").addEventListener("click", function () {
      state.view = "tools";
      state.detailId = null;
      render();
    });
    var sb = $("syncBtn");
    if (sb) sb.addEventListener("click", manualSync);
    $("addBtn").addEventListener("click", function () { openEditor(null, true); });
    $("tabTools").addEventListener("click", function () {
      state.view = "tools";
      state.detailId = null;
      render();
    });
    $("tabSettings").addEventListener("click", function () {
      state.view = "settings";
      state.detailId = null;
      render();
    });
    sheetCancel.addEventListener("click", closeSheet);
    backdrop.addEventListener("click", closeSheet);
    sheetDone.addEventListener("click", function () { if (sheetAction) sheetAction(); });
    $("importFile").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) importJsonFile(f);
      e.target.value = "";
    });
    $("photoFile").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      compressImage(f, function (data) {
        var hidden = $("fPhoto");
        var prev = $("fPhotoPrev");
        if (hidden) hidden.value = data;
        if (prev) prev.src = data;
      });
      e.target.value = "";
    });
  }

  function start(seed) {
    state.seed = seed;
    loadLayout();
    loadSort();
    var saved = loadSaved();
    if (saved) {
      state.tools = saved.tools.map(normalizeTool);
      // Drop retired seed tools (the removed contractor bag TT-011, and the removed charger TT-010
      // plus any other charger), without touching anything else saved on the phone.
      var beforeRetire = state.tools.length;
      state.tools = dropChargers(state.tools);
      if (state.tools.length !== beforeRetire) save({ localOnly: true });
      // Add any seed tools this device has not seen yet (for example newly staged items),
      // without touching tools already saved on the device.
      var seen = null;
      try { seen = JSON.parse(localStorage.getItem(STORE_KEY + ".seedSeen") || "null"); } catch (e) { seen = null; }
      if (!seen) {
        // Devices saved before this change already received TT-001 through TT-019.
        seen = {};
        for (var k = 1; k <= 19; k++) seen["TT-" + String(k).padStart(3, "0")] = true;
      }
      var have = {};
      state.tools.forEach(function (t) { have[t.tag || t.id] = true; });
      var added = false;
      (seed.tools || []).forEach(function (t) {
        var key = t.tag || t.id;
        if (!key || seen[key]) return;
        seen[key] = true;
        if (!have[key]) { state.tools.push(normalizeTool(clone(t))); added = true; }
      });
      try { localStorage.setItem(STORE_KEY + ".seedSeen", JSON.stringify(seen)); } catch (e) {}
      // Refresh catalog names (and category/photo if still the old catalog values)
      // on seed tools this phone already has, without touching status, checkout, van, job, or notes.
      var seedByKey = {};
      (seed.tools || []).forEach(function (t) { seedByKey[t.tag || t.id] = t; });
      var refreshed = false;
      state.tools.forEach(function (t) {
        var key = t.tag || t.id;
        var src = seedByKey[key];
        var prev = PREVIOUS_SEED_NAMES[key];
        if (!src || !prev) return;
        if (prev.indexOf(t.name) !== -1 && t.name !== src.name) {
          t.name = src.name;
          refreshed = true;
        }
        if ((!t.groupLabel || prev.indexOf(t.groupLabel) !== -1) && t.groupLabel !== src.groupLabel) {
          t.groupLabel = src.groupLabel || src.name;
          refreshed = true;
        }
      });
      var specFields = ["motorType", "platform", "series", "releaseDate", "purchaseDate", "warranty", "keySpecs"];
      var seedByModel = {};
      (seed.tools || []).forEach(function (t) { if (t.model && Array.isArray(t.stats) && t.stats.length && !seedByModel[t.model]) seedByModel[t.model] = t.stats; });
      state.tools.forEach(function (t) {
        var src = seedByKey[t.tag || t.id];
        var stats = src && Array.isArray(src.stats) && src.stats.length ? src.stats : (t.model ? seedByModel[t.model] : null);
        if (!stats || !stats.length) return;
        if (JSON.stringify(t.stats || []) !== JSON.stringify(stats)) {
          t.stats = clone(stats);
          refreshed = true;
        }
      });
      state.tools.forEach(function (t) {
        var src = seedByKey[t.tag || t.id];
        if (!src) return;
        specFields.forEach(function (f) {
          if ((t[f] == null || t[f] === "") && src[f]) {
            t[f] = src[f];
            refreshed = true;
          }
        });
        if (src.model === "48-22-8425" && Number(t.unitCount) === 2 && Number(src.unitCount) === 3) {
          t.unitCount = 3;
          refreshed = true;
        }
      });
      state.tools.forEach(function (t) {
        if (fillReleaseDateFromModel(t)) refreshed = true;
      });
      // One-time fill of the M12 cable stapler price (TT-018) when this phone still has it blank.
      // A price someone typed is left alone, and a later blank stays blank after this runs once.
      var priceFixKey = STORE_KEY + ".tt018Price292";
      var priceFixed = false;
      try { priceFixed = localStorage.getItem(priceFixKey) === "1"; } catch (e) { priceFixed = false; }
      if (!priceFixed) {
        state.tools.forEach(function (t) {
          var key = t.tag || t.id;
          if (key !== "TT-018") return;
          var src = seedByKey[key];
          if (!src || src.price == null || src.price === "") return;
          if (t.price == null || t.price === "") {
            t.price = src.price;
            if ((!t.priceNote || t.priceNote === "") && src.priceNote) t.priceNote = src.priceNote;
            refreshed = true;
          }
        });
        try { localStorage.setItem(priceFixKey, "1"); } catch (e) {}
      }
      if (added || refreshed) save({ localOnly: true });
      reconcileCatalog(state.tools);
      if (catalogPushNeeded) save({ localOnly: true });
    } else {
      state.tools = dropChargers(clone(seed.tools || []).map(normalizeTool));
      reconcileCatalog(state.tools);
      save({ localOnly: true });
      var seenAll = {};
      state.tools.forEach(function (t) { seenAll[t.tag || t.id] = true; });
      try { localStorage.setItem(STORE_KEY + ".seedSeen", JSON.stringify(seenAll)); } catch (e) {}
    }
    var meta = loadSyncMeta();
    if (meta) {
      state.syncVersion = Number(meta.version) || 0;
      state.lastSyncedAt = meta.lastSyncedAt || "";
      state.dirty = !!meta.dirty;
      state.deletedIds = meta.deletedIds && typeof meta.deletedIds === "object" ? meta.deletedIds : {};
    } else if (saved) {
      // Preserve any real pre-sync check-outs/history on an existing phone
      var hadPreSyncActivity = false;
      var fallbackTs = saved.savedAt || nowIso();
      state.tools.forEach(function (t) {
        if (t.status !== "available" || (t.history && t.history.length > 0)) {
          t.updatedAt = t.updatedAt || fallbackTs;
          hadPreSyncActivity = true;
        }
      });
      if (hadPreSyncActivity) {
        state.dirty = true;
        saveLocal();
      }
    }
    applyTheme(currentTheme());
    bindChrome();
    render();
    initSyncLoops();
    pullSync({ force: true });
  }

  fetch("tools-seed.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("seed"); return r.json(); })
    .then(start)
    .catch(function () {
      main.innerHTML = '<div class="empty">Could not load the tool list.</div>';
    });
})();
