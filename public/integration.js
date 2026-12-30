/* Level Up: connects the frontend to Supabase and Google Calendar.
   Loaded after the main app script. It reuses the app's globals (S, SK, render, ...). */
(function () {
  "use strict";
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  let SB = null, SESSION = null, U = null, READY = false, GCAL = false, GCAL_WHY = "", lastJson = "", saveT = 0, syncing = false;
  let REV = 0, BASE = null, writeBusy = false, writeAgain = false, checkBusy = false, pendingRemote = null, syncChannel = null, syncWarned = false, lastRemoteNotice = 0;
  const G = { busy: {}, all: [], real: [], range: "" };
  const NF = new Set();
  const PERSIST = ["points","range","dark","theme","snd","nid","q","mood","xp","tasks","hab","goals","goalProgress","goalsMigrated","_goalsDeduped","skillDefs","skillTrophies","subSkills","subSkillProgress","skillMinutes","personalityLevelUpCounts","personalityAwardedEvents","skillCat","reminderSettings","pomo","water","sleep","meds","customWellness","library","visionBoard","allowBackToBack","habArch","habitMonth","toolsList","dashboardGuideDismissed","jr","journalPage","log","dh","rt","joined","lc","mk","streak","tour","ms","py","ev","name","pd","simDifficulty","habitEditId","seasonHistory","activeSeasonMonth","seasonStartDate","simLastAccruedDate","pet","userSong","homeListTab"];
  const DEF_RT = { wake: "07:00", sleep: "23:30", ws: "08:00", we: "22:00", busy: 0, bf: "09:00", bt: "16:00" };
  const COLORS = ["#ffd34d","#5ff0ff","#8dffc0","#ff8ac8","#c9bcff","#ff8a9a"];
  const ICONS = { Fitness: "FIT", Mindset: "MIND", Academics: "BOOK", Communication: "TALK", Personality: "" };

  /* ---------- helpers ---------- */
  const hm = (t) => { const [a, b] = String(t).split(":").map(Number); return a * 60 + b; };
  const mh = (n) => pad(Math.floor(n / 60) % 24) + ":" + pad(n % 60);
  const plusD = (d, k) => { const x = new Date(d + "T00:00"); x.setDate(x.getDate() + k); return iso(x); };
  const isWk = (d) => { const g = new Date(d + "T00:00").getDay(); return g > 0 && g < 6; };
  const api = (path, o = {}) => fetch(path, { ...o, headers: { "Content-Type": "application/json", ...(SESSION ? { Authorization: "Bearer " + SESSION.access_token } : {}) } });
  const span = (t) => dl(t.date) + ", " + fmtT(t.time) + "–" + fmtT(mh(hm(t.time) + t.min));
  const doneAll = () => S.tasks.filter((t) => t.done).length + (S.pd || 0);

  /* ---------- state ---------- */
  function freshState() {
    S.points = 0; S.nid = 1; S.tasks = []; S.goals = []; S.goalProgress = { books: 0, run: 0, study: 0, projects: 0 }; S.goalsMigrated = true; S._goalsDeduped = true; S.toolsList = []; S.allowBackToBack = false; S.dashboardGuideDismissed = false; S.skillDefs = typeof DEFAULT_SKILL_DEFS === "object" ? JSON.parse(JSON.stringify(DEFAULT_SKILL_DEFS)) : JSON.parse(JSON.stringify(SK)); S.skillTrophies = {}; S.subSkills = {}; S.subSkillProgress = {}; S.skillMinutes = { Academics: 0, Tech: 0, Communication: 0 }; S.personalityLevelUpCounts = {}; S.personalityAwardedEvents = []; S.skillCat = "Academics"; S.reminderSettings = { enabled: false, leadMinutes: 10, dailyEnabled: false, dailyTime: "20:00" }; S.pomo = { mode: "focus", focusMin: 25, shortMin: 5, longMin: 15, longEvery: 4, autoBreak: true, autoFocus: false, skill: "", taskId: "", running: false, endAt: 0, remainingSec: 1500, round: 1, todayDate: TODAY, todaySessions: 0, todayMinutes: 0, totalSessions: 0, totalMinutes: 0, chartRange: "week", daily: {}, history: [] }; S.water = { goalMl: 3000, date: TODAY, ml: 0, chartRange: "week", daily: {} }; S.sleep = { goalMin: 480, date: TODAY, minutes: 0, chartRange: "week", daily: {} }; S.meds = { date: TODAY, taken: false, takenAt: "", label: "Daily Medication", daily: {} }; S.customWellness = []; S.library = { shelves: [{ id: "shelf-study", name: "Study" }, { id: "shelf-personal", name: "Personal" }], books: [], filter: "all", search: "" }; S.visionBoard = { images: [] }; S.jr = []; S.log = []; S.dh = {}; S.habArch = {}; S.habitMonth = TODAY.slice(0, 7); S.ev = {}; S.pd = 0; S.streak = 0;
    S.xp = {}; Object.keys(SK).forEach((k) => (S.xp[k] = 0));
    S.mk = TODAY.slice(0, 7); S.joined = TODAY; S.lc = plusD(TODAY, -1); S.rt = { ...DEF_RT }; S.tour = false; S.ms = "";
    S.seasonHistory = []; S.activeSeasonMonth = TODAY.slice(0, 7); S.seasonStartDate = TODAY; S.simLastAccruedDate = TODAY; S.pl = [];
    S.hab = HB.map((h) => ({ i: h[0], n: h[1], sk: h[2], c: h[3], d: Array.from({ length: dim }, () => null), cr: TODAY, st: 0 }));
  }
  function applyState(row) {
    const o = row.S || {};
    PERSIST.forEach((k) => { if (o[k] !== undefined) S[k] = o[k]; });
    if (!o.skillDefs && row.SK && Object.keys(row.SK).length) { S.skillDefs = JSON.parse(JSON.stringify(row.SK)); }
    if (typeof syncSkillDefs === "function") syncSkillDefs();
    if (row.ac) document.documentElement.style.setProperty("--ac", row.ac);
  }
  function normalise() {
    S.rt = { ...DEF_RT, ...(S.rt || {}) }; if (typeof syncSkillDefs === "function") syncSkillDefs();
    if (Array.isArray(S.seasonHistory)) { const byMonth = new Map(); S.seasonHistory.forEach((s) => { if (!s || typeof s !== "object") return; const k = String(s.month || "").trim(); if (!k) return; const prev = byMonth.get(k); if (!prev || (Number(s.trophies) || 0) > (Number(prev.trophies) || 0)) byMonth.set(k, s); }); S.seasonHistory = [...byMonth.values()]; }
    S.dh = S.dh || {}; S.ev = S.ev || {}; S.habArch = S.habArch || {}; S.habitMonth = S.habitMonth || TODAY.slice(0, 7); S.goals = Array.isArray(S.goals) ? S.goals : []; if (typeof normalizeGoals === "function") normalizeGoals(); S.toolsList = Array.isArray(S.toolsList) ? S.toolsList : []; S.allowBackToBack = !!S.allowBackToBack; S.dashboardGuideDismissed = !!S.dashboardGuideDismissed; S.subSkills = S.subSkills && typeof S.subSkills === "object" ? S.subSkills : {}; S.subSkillProgress = S.subSkillProgress && typeof S.subSkillProgress === "object" ? S.subSkillProgress : {}; S.skillMinutes = { Academics: 0, Tech: 0, Communication: 0, ...(S.skillMinutes || {}) }; S.personalityLevelUpCounts = S.personalityLevelUpCounts && typeof S.personalityLevelUpCounts === "object" ? S.personalityLevelUpCounts : {}; S.personalityAwardedEvents = Array.isArray(S.personalityAwardedEvents) ? S.personalityAwardedEvents : []; S.skillCat = S.skillCat || "Academics"; S.reminderSettings = { enabled: false, leadMinutes: 10, dailyEnabled: false, dailyTime: "20:00", ...(S.reminderSettings || {}) }; if (typeof pomoState === "function") pomoState(); if (typeof waterState === "function") waterState(); if (typeof libState === "function") libState(); S.streak = S.streak || 0;
    S.mk = S.mk ? normalizedHabitMonth(S.mk) : TODAY.slice(0, 7); S.habitMonth = S.habitMonth ? normalizedHabitMonth(S.habitMonth) : S.mk; S.joined = S.joined || TODAY; S.lc = S.lc || plusD(TODAY, -1);
    Object.keys(SK).forEach((k) => { if (S.xp[k] == null) S.xp[k] = 0; });
    S.tasks.forEach((t) => { delete t.diff; if (!t.date) t.date = TODAY; S.nid = Math.max(S.nid || 1, (t.id || 0) + 1); });
    S.hab.forEach((h, i) => { if (!h.cr) h.cr = S.joined; if (h.st == null) h.st = 0; if (!SK[h.sk]) h.sk = "Personality"; h.hid = h.hid || ("habit-" + String(h.cr || S.joined || TODAY) + "-" + String(h.n || "") + "-" + i); h.restDays = Array.isArray(h.restDays) ? [...new Set(h.restDays.map(Number).filter(n => n >= 0 && n <= 6))] : []; h.streakShields = Math.max(0, Math.floor(Number(h.streakShields) || 0)); h.shieldedDays = Array.isArray(h.shieldedDays) ? h.shieldedDays : []; h.streakShieldRewards = Array.isArray(h.streakShieldRewards) ? h.streakShieldRewards : []; h.streakShieldMilestone = Math.max(0, Math.floor(Number(h.streakShieldMilestone) || 0)); });
    S.journalPage = Math.max(0, Math.floor(Number(S.journalPage) || 0)); S.jr = Array.isArray(S.jr) ? S.jr : []; S.jr.forEach((e, i) => { if (e && e.id == null) e.id = "jr-" + i + "-" + String(e.isoDate || e.d || "entry"); }); S.cv = S.cv || "month"; S.hf = "all"; S.cq = S.cq || "";
  }
  function payload() {
    const s = {}; PERSIST.forEach((k) => (s[k] = S[k]));
    return { S: s, SK, ac: document.documentElement.style.getPropertyValue("--ac") || "" };
  }
  function applyXpProfile(profile, persist = true) {
    if (!profile || typeof profile !== "object") return false;
    let changed = false;
    const pts = Number(profile.points);
    if (Number.isFinite(pts) && pts >= 0 && Math.floor(pts) !== Number(S.points)) {
      S.points = Math.max(0, Math.min(10000000, Math.floor(pts)));
      changed = true;
    }
    const canonical = profile.skill_xp && typeof profile.skill_xp === "object" && !Array.isArray(profile.skill_xp)
      ? profile.skill_xp : {};
    const keys = new Set([...Object.keys(SK), ...Object.keys(canonical)]);
    for (const key of keys) {
      if (!SK[key]) continue;
      // The new skill model derives Academics/Tech/Communication from minutes and
      // Mindset/Fitness from editable habit checkmarks. Do not overwrite those local
      // counters with the legacy profile XP ledger; Personality remains server-authoritative.
      if (key !== "Personality") continue;
      const n = Number(canonical[key]);
      const value = Number.isFinite(n) ? Math.max(0, Math.min(10000000, Math.floor(n))) : 0;
      if (Number(S.xp[key] || 0) !== value) changed = true;
      S.xp[key] = value;
    }
    if (typeof profile.name === "string" && profile.name.trim() && S.name !== profile.name) {
      S.name = profile.name.slice(0, 80);
      changed = true;
    }
    if (changed && persist && READY) save();
    return changed;
  }

  /* ---------- safe multi-device state sync ---------- */
  const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const stableStringify = (v) => JSON.stringify(v, (_, x) => x && typeof x === "object" && !Array.isArray(x)
    ? Object.keys(x).sort().reduce((o, k) => { o[k] = x[k]; return o; }, {}) : x);
  const same = (a, b) => stableStringify(a) === stableStringify(b);
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  function entityKey(path, item) {
    if (!isObj(item)) return null;
    if (path.endsWith(".tasks") && item.id != null) return "id:" + item.id;
    if (path.endsWith(".goals")) return item.created != null ? "created:" + item.created : (item.id != null ? "id:" + item.id : null);
        if (path.endsWith(".jr") && item.id != null) return "id:" + item.id;
    if (path.endsWith(".hab")) return "habit:" + [item.cr || "", item.sk || "", item.n || "", item.i || ""].join("|");
    if (path.endsWith(".log") && item.t != null) return "t:" + item.t;
    if (path.endsWith(".seasonHistory") && item.month != null) return "month:" + item.month;
    if (path.endsWith(".toolsList") && item.id != null) return "id:" + item.id;
    return null;
  }
  function keyedArrayMerge(base, local, remote, path) {
    const all = [...new Set([...base, ...local, ...remote].map(x => entityKey(path, x)).filter(Boolean))];
    // Only use identity-based merging when every item on all sides has a stable key.
    if (!all.length || [...base, ...local, ...remote].some(x => !entityKey(path, x))) return null;
    const bm = new Map(base.map(x => [entityKey(path, x), x]));
    const lm = new Map(local.map(x => [entityKey(path, x), x]));
    const rm = new Map(remote.map(x => [entityKey(path, x), x]));
    const order = [...local.map(x => entityKey(path, x)), ...remote.map(x => entityKey(path, x))];
    const merged = new Map();
    for (const key of all) {
      const v = merge3(bm.get(key), lm.get(key), rm.get(key), path + "[" + key + "]");
      if (v !== undefined) merged.set(key, v);
    }
    return [...new Set(order)].filter(k => merged.has(k)).map(k => merged.get(k));
  }
  function isPrefix(a, b) { return a.length <= b.length && a.every((x, i) => same(x, b[i])); }
  function isSuffix(a, b) { return a.length <= b.length && a.every((x, i) => same(x, b[b.length - a.length + i])); }
  function merge3(base, local, remote, path = "") {
    if (same(local, base)) return clone(remote);
    if (same(remote, base) || same(local, remote)) return clone(local);
    if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
      const keyed = keyedArrayMerge(base, local, remote, path);
      if (keyed) return keyed;
      // Preserve concurrent additions to chat/history arrays instead of choosing one device.
      if (isPrefix(base, local) && isPrefix(base, remote)) {
        const out = [...base];
        for (const item of [...local.slice(base.length), ...remote.slice(base.length)]) if (!out.some(x => same(x, item))) out.push(clone(item));
        return out.slice(-Math.max(250, base.length));
      }
      if (base.length && isSuffix(base, local) && isSuffix(base, remote)) {
        const additions = [...local.slice(0, local.length - base.length), ...remote.slice(0, remote.length - base.length)];
        const unique = additions.filter((x, i) => additions.findIndex(y => same(x, y)) === i);
        return [...unique, ...base.map(clone)].slice(0, Math.max(500, base.length));
      }
      const out = [];
      const n = Math.max(base.length, local.length, remote.length);
      for (let i = 0; i < n; i++) {
        const v = merge3(base[i], local[i], remote[i], path + "[" + i + "]");
        if (v !== undefined) out[i] = v;
      }
      return out;
    }
    if (isObj(base) && isObj(local) && isObj(remote)) {
      const out = {};
      const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
      for (const k of keys) {
        const v = merge3(base[k], local[k], remote[k], path ? path + "." + k : k);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    // Same-field simultaneous edits are inherently ambiguous; keep this device's edit,
    // while the surrounding merge still retains changes to unrelated fields/records.
    return clone(local);
  }
  function applyRemoteState(remoteState) {
    if (!remoteState || !remoteState.S) return;
    applyState(remoteState);
    normalise();
  }
  function refreshSyncBase(state, revision) {
    BASE = clone(state); REV = Number(revision) || 0; lastJson = stableStringify(BASE);
  }
  function pendingKey() { return U && U.id ? "levelup.pending.v2:" + U.id : null; }
  function readPending() {
    const key = pendingKey(); if (!key) return null;
    try { const item = JSON.parse(localStorage.getItem(key) || "null"); return item && item.state && item.state.S ? item : null; }
    catch (_) { return null; }
  }
  function cachePending() {
    const key = pendingKey(); if (!key) return;
    try { localStorage.setItem(key, JSON.stringify({ state: payload(), base: BASE, revision: REV, at: Date.now() })); } catch (_) {}
  }
  function clearPendingIfClean() {
    const key = pendingKey(); if (!key) return;
    if (stableStringify(payload()) === lastJson) { try { localStorage.removeItem(key); } catch (_) {} }
    else cachePending();
  }
  function incomingRemote(row) {
    if (!READY || !row || !row.state || !Number.isFinite(Number(row.revision))) return;
    const r = Number(row.revision);
    if (r <= REV) return;
    if (writeBusy) {
      if (!pendingRemote || Number(pendingRemote.revision) < r) pendingRemote = row;
      return;
    }
    const local = payload();
    const wasDirty = stableStringify(local) !== lastJson;
    const merged = BASE ? merge3(BASE, local, row.state) : clone(row.state);
    refreshSyncBase(row.state, r);
    applyRemoteState(merged);
    const after = payload();
    if (stableStringify(after) !== lastJson) save();
    if (stableStringify(after) !== stableStringify(local)) {
      render();
      const now = Date.now();
      if (now - lastRemoteNotice > 15000) {
        toast(wasDirty ? "Synced updates from both devices" : "Updated from your other device");
        lastRemoteNotice = now;
      }
    }
  }
  async function pollState() {
    if (!READY || !SB || checkBusy || !U) return;
    checkBusy = true;
    try {
      const { data, error } = await SB.from("user_state").select("state,revision,updated_at").eq("user_id", U.id).maybeSingle();
      if (error) throw error;
      if (data) incomingRemote(data);
    } catch (e) { console.warn("Level Up sync check failed", e); }
    finally { checkBusy = false; }
  }
  function startStateSync() {
    if (syncChannel) { try { SB.removeChannel(syncChannel); } catch (e) {} }
    try {
      syncChannel = SB.channel("user-state-" + U.id)
        .on("postgres_changes", { event: "*", schema: "public", table: "user_state", filter: "user_id=eq." + U.id }, (event) => incomingRemote(event.new))
        .subscribe();
    } catch (e) { console.warn("Realtime unavailable; periodic sync remains enabled", e); }
    setInterval(pollState, 20000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { pollState(); flush(); } });
    window.addEventListener("online", () => { pollState(); flush(); });
  }
  const _localSave = typeof save === "function" ? save : null;
  save = function () {
    if (!READY) {
      if (_localSave) _localSave();
      return;
    }
    clearTimeout(saveT);
    if (stableStringify(payload()) === lastJson) { clearPendingIfClean(); return; }
    cachePending();
    saveT = setTimeout(flush, 900);
  };
  async function flush() {
    if (!READY || !SB || !U) return;
    if (writeBusy) { writeAgain = true; return; }
    clearTimeout(saveT);
    writeBusy = true;
    try {
      let attempts = 0;
      while (attempts < 5) {
        const p = payload(), j = stableStringify(p);
        if (j === lastJson) break;
        const { data, error } = await SB.rpc("save_user_state", { p_state: p, p_expected_revision: REV });
        if (error) throw error;
        const result = Array.isArray(data) ? data[0] : data;
        if (result && result.saved) {
          refreshSyncBase(result.state || p, result.revision);
          try {
            const xpResponse = await api("/api/xp/sync", { method: "POST", body: JSON.stringify({}) });
            const xpResult = await xpResponse.json().catch(() => ({}));
            if (xpResponse.ok && xpResult.me) {
              const profileChanged = applyXpProfile(xpResult.me, false);
              if (profileChanged) {
                // Update profile/leaderboard-facing counters immediately after server reconciliation.
                try { render(); } catch (_) {}
              }
            } else console.warn("Secure XP sync is unavailable; run the latest supabase/schema.sql.", xpResult.error || xpResponse.status);
          } catch (e) { console.warn("Secure XP sync failed.", e); }
          if (stableStringify(payload()) !== lastJson) writeAgain = true;
          break;
        }
        // Stale revision: merge the local changes onto the latest remote document and retry.
        if (result && result.state && Number.isFinite(Number(result.revision))) {
          const localNow = payload();
          const merged = BASE ? merge3(BASE, localNow, result.state) : clone(result.state);
          refreshSyncBase(result.state, result.revision);
          applyRemoteState(merged);
          if (stableStringify(payload()) !== stableStringify(localNow)) render();
          attempts++;
          continue;
        }
        // Row was removed elsewhere; retry as a first insert on the next pass.
        REV = 0; BASE = null; lastJson = ""; attempts++;
      }
      if (attempts >= 5 && stableStringify(payload()) !== lastJson) throw new Error("State changed repeatedly while saving. Please retry.");
      clearPendingIfClean();
    } catch (e) {
      console.error("Level Up multi-device save failed", e);
      if (!syncWarned) {
        syncWarned = true;
        toast(String(e && e.message || "Sync error").includes("save_user_state") ? "Run the latest supabase/schema.sql to enable safe sync" : "Could not sync right now; your changes will retry on the next save");
      }
      // Keep a per-user recovery copy so pending edits survive a browser reload/offline period.
      cachePending();
      // Retry on the next save action or when the app returns online/visible; do not spin in a loop.
      writeAgain = false;
    } finally {
      writeBusy = false;
      if (pendingRemote) { const pending = pendingRemote; pendingRemote = null; incomingRemote(pending); }
      if (writeAgain) { writeAgain = false; save(); }
    }
    syncCal();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });

  /* ---------- day close: failed tasks, missed habits, bonuses ---------- */
  function ensureGrid(mk) {
    const target = normalizedHabitMonth(mk);
    const cur = S.mk ? normalizedHabitMonth(S.mk) : "";
    if (cur === target) { S.mk = target; S.habitMonth = target; return; }
    if (cur && Array.isArray(S.hab) && S.hab.length && !S.habArch[cur]) {
      S.habArch[cur] = S.hab.map((h) => ({ hid: h.hid, n: h.n, sk: h.sk, ss: h.ss, restDays: h.restDays, streakShields: h.streakShields, shieldedDays: h.shieldedDays, streakShieldMilestone: h.streakShieldMilestone, streakShieldRewards: h.streakShieldRewards, progressSubskillByDay: h.progressSubskillByDay, progressTicksLogged: h.progressTicksLogged, personalityBonusAwarded: h.personalityBonusAwarded, skillLevelUps: h.skillLevelUps, personalityLevelUpAt: h.personalityLevelUpAt, d: h.d }));
    }
    const [y, m] = target.split("-").map(Number), n = new Date(y, m, 0).getDate();
    S.hab.forEach((h) => { h.d = Array.from({ length: n }, () => null); });
    S.mk = target;
    S.habitMonth = target;
  }
  function closeDays() {
    let delta = 0, failed = 0, missed = 0, d = plusD(S.lc, 1);
    while (d < TODAY) {
      ensureGrid(d.slice(0, 7));
      const i = +d.slice(8) - 1, dayT = S.tasks.filter((t) => t.date === d);
      dayT.forEach((t) => { if (!t.done && !t.fail) { t.fail = true; t.missed = true; t.status = "missed"; t.missedAt = t.missedAt || TODAY; failed++; logA("task", "Missed “" + t.t + "”"); } });
      S.hab.forEach((h) => {
        const rest = typeof isHabitRestDate === "function" && isHabitRestDate(h, d);
        if (h.d[i] == null && rest) { h.d[i] = 2; }
        else if (h.d[i] == null && h.cr && d > h.cr) {
          const protectedByShield = typeof protectHabitMiss === "function" && protectHabitMiss(h, d);
          if (!protectedByShield) {
            h.d[i] = 0; missed++; h.st = 0; h.streakShieldMilestone = 0;
            h.missedPenalizedDays = [];
          }
        }
        if (h.d[i] === 1) { h.st = (h.st || 0) + 1; }
        else if (h.d[i] === 0) { h.st = 0; h.streakShieldMilestone = 0; }
        // Rest and shielded days are neutral: preserve continuity without a tick or penalty.
      });
      if (dayT.length) {
        const ok = dayT.filter((t) => t.done).length / dayT.length >= 0.7;
        S.streak = ok ? S.streak + 1 : 0;
      }
      d = plusD(d, 1);
    }
    ensureGrid(TODAY.slice(0, 7));
    S.lc = plusD(TODAY, -1);
    if (!S.py || S.py.d !== TODAY) S.py = { d: TODAY, p: Math.max(0, S.points + delta) };
    if (delta || failed || missed) {
      logA("day", "Past days closed: " + (delta ? (delta >= 0 ? "+" : "−") + Math.abs(delta) + " trophies (" : "(") + failed + " missed tasks, " + missed + " missed habits)");
      if (delta) {
        setTimeout(() => toast("Past days closed: " + (delta >= 0 ? "+" : "−") + Math.abs(delta) + " TROPHIES"), 1800);
        setPoints(S.points + delta);
      }
    }
    // keep the task list light: archive old finished tasks
    const cut = plusD(TODAY, -60);
    const old = S.tasks.filter((t) => t.date < cut && (t.done || t.fail));
    if (old.length) { S.pd = (S.pd || 0) + old.filter((t) => t.done).length; S.tasks = S.tasks.filter((t) => !old.includes(t)); }
  }

  /* ---------- history, habit xp, done date ---------- */
  const _tog = tog;
  tog = function (id) {
    const t = S.tasks.find((x) => x.id === id), was = t && t.done, dd0 = t && t.dd;
    _tog(id);
    if (!t) return;
    if (t.done && !was) { t.dd = typeof localToday === "function" ? localToday() : TODAY; t.completedAt = t.completedAt || new Date().toISOString(); hist(t.dd, t.sk, 1); }
    else if (!t.done && was) { hist(dd0 || TODAY, t.sk, -1); /* retain completion date/timestamp for cumulative daily accounting */ }
    save();
  };
  function hist(d, sk, n) { const o = (S.dh[d] = S.dh[d] || {}); o[sk] = Math.max(0, (o[sk] || 0) + n); }
  const _hc = hcell;
  hcell = function (hi, day) { _hc(hi, day); save(); };
  taskGraph = function () {
    const n = S.range, days = Array.from({ length: n }, (_, i) => addD(i - (n - 1)));
    const ser = Object.keys(SK).map((k) => ({ c: SK[k].c, v: days.map((d) => (S.dh[d] && S.dh[d][k]) || 0) }));
    return `<div class="row between" style="margin-bottom:10px"><span class="mu">Tasks done per day</span><div class="seg">${[7, 30, 90].map((v) => `<button data-rg="${v}" aria-pressed="${S.range == v}">${v}D</button>`).join("")}</div></div>${line(ser, days.map((d, i) => (i == n - 1 ? "Today" : n - 1 - i + "d ago")))}<div class="lg">${Object.keys(SK).map((k) => `<span><i class="dot" style="background:${SK[k].c}"></i>${k}</span>`).join("")}</div>`;
  };

  /* ---------- Google Calendar ---------- */
  function gcalWhy(r) {
    const m = { no_token: "No Google login is saved yet. Press CONNECT and allow calendar access.", server_not_configured: "The server is missing SUPABASE_SERVICE_ROLE_KEY.", storage_error: "The google_tokens table could not be read. Run supabase/schema.sql in Supabase.", google_client_not_configured: "The server is missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.", refresh_failed: "Google rejected the saved login (it may have expired). Press RECONNECT.", google_403: "Google Calendar API is not enabled for your Google Cloud project, or calendar access was not granted.", google_401: "Google rejected the saved login. Press RECONNECT." };
    return r ? (m[r] || "Google Calendar returned: " + r) : "";
  }
  async function loadGev(from, to) {
    if (!SESSION) return;
    try {
      const r = await api(`/api/gcal?from=${encodeURIComponent(new Date(from + "T00:00").toISOString())}&to=${encodeURIComponent(new Date(to + "T23:59").toISOString())}`);
      const j = await r.json(); GCAL = !!j.connected; GCAL_WHY = GCAL ? "" : String(j.reason || "");
      if (!GCAL) return;
      G.all = j.events; G.busy = {};
      j.events.forEach((e) => {
        if (e.allDay || e.app) return;
        const s = new Date(e.start), en = new Date(e.end);
        if (Number.isNaN(s.getTime()) || Number.isNaN(en.getTime())) return;
        const startDay = iso(s), endDay = iso(en);
        const startMin = s.getHours() * 60 + s.getMinutes();
        const endMin = en.getHours() * 60 + en.getMinutes();
        if (startDay === endDay) {
          (G.busy[startDay] = G.busy[startDay] || []).push([startMin, Math.max(endMin, startMin + 5)]);
          return;
        }
        let cur = startDay, guard = 0;
        while (cur <= endDay && guard++ < 60) {
          const a = cur === startDay ? startMin : 0;
          const b = cur === endDay ? endMin : 1440;
          if (b > a) (G.busy[cur] = G.busy[cur] || []).push([a, b]);
          cur = plusD(cur, 1);
        }
      });
      G.range = from + "|" + to;
    } catch (e) { /* offline: plan without Google events */ }
  }
  async function syncCal() {
    if (!GCAL || syncing || !SESSION) return;
    syncing = true;
    try {
      let n = 0, changed = false;
      const ids = new Set(S.tasks.map((t) => String(t.id)));
      for (const k of Object.keys(S.ev)) {
        if (ids.has(k) || n >= 20) continue;
        n++;
        const r = await api("/api/gcal", { method: "POST", body: JSON.stringify({ op: "delete", ev: S.ev[k].e }) });
        const j = await r.json().catch(() => ({}));
        if (j.connected === false) { GCAL = false; break; }
        if (r.ok && j.ok) { delete S.ev[k]; changed = true; }
      }
      const lim = plusD(TODAY, -7);
      if (GCAL) for (const t of S.tasks) {
        if (n >= 20) break;
        if (!t.time || !t.date || t.fail || t.calendarSyncPending || t.date < lim) continue;
        const h = [t.t, t.date, t.time, t.min, !!t.done, t.sk, P(t)].join("|"), cur = S.ev[t.id];
        if (cur && cur.h === h) continue;
        n++;
        const r = await api("/api/gcal", { method: "POST", body: JSON.stringify({ op: "upsert", task: { id: t.id, t: t.t, date: t.date, time: t.time, min: t.min, sk: t.sk, pri: t.pri, pts: P(t), done: !!t.done, ev: cur && cur.e, tz: TZ } }) });
        const j = await r.json().catch(() => ({}));
        if (j.connected === false) { GCAL = false; break; }
        if (j.ev) { S.ev[t.id] = { e: j.ev, h }; changed = true; }
      }
      if (changed) { lastJson = ""; save(); }
    } catch (e) { /* try again on next save */ }
    syncing = false;
  }

  /* ---------- scheduler: finds a real free slot ---------- */
  const WIN = { morning: [[360, 720]], afternoon: [[720, 1080]], evening: [[1200, 1320], [1080, 1320]], night: [[1260, 1380]] };
  const PREF = { Academics: ["evening", "afternoon"], Fitness: ["morning", "evening"], Communication: ["afternoon", "morning"], Mindset: ["morning", "night"], Personality: ["afternoon", "evening"] };
  function busyOn(d, skip) {
    const b = [];
    S.tasks.forEach((t) => { if (t.id !== skip && t.date === d && t.time && !t.done && !t.fail) b.push([hm(t.time), hm(t.time) + t.min]); });
    (G.busy[d] || []).forEach((x) => b.push(x));
    if (S.rt.busy && isWk(d)) b.push([hm(S.rt.bf), hm(S.rt.bt)]);
    return b.sort((x, y) => x[0] - y[0]);
  }
  function fit(d, min, lo, hi, skip) {
    const BR = 15; let c = Math.ceil(lo / 15) * 15;
    for (const [s, e] of busyOn(d, skip)) {
      if (e + BR <= c) continue;
      if (c + min + BR <= s) break;
      c = Math.max(c, Math.ceil((e + BR) / 15) * 15);
    }
    return c + min <= hi ? c : -1;
  }
  function slot(d, min, sk, win, skip) {
    const ws = hm(S.rt.ws), we = hm(S.rt.we); let lo = ws;
    if (d === TODAY) { const n = new Date(); lo = Math.max(lo, Math.ceil((n.getHours() * 60 + n.getMinutes() + 10) / 15) * 15); }
    for (const w of [win, ...(PREF[sk] || ["afternoon", "evening"])].filter((x) => WIN[x])) {
      for (const [wa, wb] of WIN[w]) {
        const a = Math.max(lo, wa), b = Math.min(we, wb);
        if (b - a >= min) { const c = fit(d, min, a, b, skip); if (c >= 0) return c; }
      }
    }
    return fit(d, min, lo, we, skip);
  }
  function place(t, win) {
    const from = t.date;
    for (let k = 0; k < 21; k++) {
      const d = plusD(from, k);
      // realism: no more than 6h of study (10h of anything) planned on one day
      const load = S.tasks.filter((x) => x.id !== t.id && x.date === d && x.time && !x.done && !x.fail && (t.sk !== "Academics" || x.sk === "Academics")).reduce((a, x) => a + x.min, 0);
      if (load + t.min > (t.sk === "Academics" ? 360 : 600) && t.min < 360) continue;
      const c = slot(d, t.min, t.sk, win, t.id);
      if (c >= 0) { t.date = d; t.time = mh(c); t.due = dueLabel(d); return d !== from; }
    }
    t.date = from; t.time = null; return false;
  }
  window.__rescheduleMissedTask = async function (taskId) {
    const task = S.tasks.find(x => String(x.id) === String(taskId));
    if (!task) return toast("Task no longer exists.");
    const original = { date: task.date, time: task.time, fail: task.fail };
    try {
      if (GCAL) await loadGev(TODAY, plusD(TODAY, 1));
      const days = [TODAY, plusD(TODAY, 1)];
      const min = Math.max(1, Math.min(480, Number(task.min) || 30));
      let picked = null;
      for (const day of days) {
        const start = day === TODAY ? Math.max(hm(S.rt.ws), Math.ceil((new Date().getHours()*60 + new Date().getMinutes() + 10)/15)*15) : hm(S.rt.ws);
        const end = hm(S.rt.we);
        const load = S.tasks.filter(x => String(x.id) !== String(task.id) && x.date === day && x.time && !x.done && !x.fail).reduce((sum,x)=>sum+(Number(x.min)||30),0);
        if (load + min > 240) continue;
        const slotAt = fit(day, min, start, end, task.id);
        if (slotAt >= 0) { picked = { day, at: slotAt }; break; }
      }
      if (!picked) { toast("No free slot found today or tomorrow. Try editing the time manually."); return; }
      task.date = picked.day; task.time = mh(picked.at); task.due = dueLabel(picked.day); task.fail = false; task.done = false; task.rescheduledAt = new Date().toISOString();
      task.rescheduledFrom = original.date || null; logA("task", "Rescheduled missed task “" + task.t + "” to " + whenText(task)); save();
      await syncCal(); render(); toast("Task rescheduled to " + whenText(task));
    } catch (error) { task.date=original.date; task.time=original.time; task.fail=original.fail; console.warn("Could not reschedule missed task",error); toast("Could not find or save an available slot."); }
  };

  /* ---------- leaderboard that grows over time ---------- */
  function rivals(off) {
    const now = new Date();
    const elapsedDays = Math.max(0, now.getDate() - 1 + Number(off || 0));
    const monthKey = now.getFullYear() + "-" + String(now.getMonth()+1).padStart(2,"0");
    const ranges = { easy:[400,600], medium:[600,700], hard:[700,900], expert:[900,1000], insane:[1000,1200] };
    const range = ranges[S.simDifficulty || "medium"] || ranges.medium;
    const stableDaily = (name, date) => { let h=2166136261; const value=name+"|"+date+"|"+(S.simDifficulty||"medium"); for(let j=0;j<value.length;j++){h^=value.charCodeAt(j);h=Math.imul(h,16777619)} return range[0]+((h>>>0)%(range[1]-range[0]+1)); };
    const myName = (S.name || "").trim().toLowerCase();
    return NM.filter(([nme]) => !myName || nme.toLowerCase() !== myName).map(([nme, r], i) => {
      let dailySimulationRewards = 0;
      for(let day=1;day<=elapsedDays;day++) dailySimulationRewards += stableDaily(nme, monthKey+"-"+String(day).padStart(2,"0"));
      return { n: nme, p: Math.max(0, Math.round(dailySimulationRewards)) };
    });
  }
  const refreshPl = () => { S.pl = [...rivals(0), ...G.real]; };
  genPlayers = function () { return rivals(0); };
  plist = function () {
    refreshPl();
    const q = (S.cq || "").trim().toLowerCase(), me = { n: S.name || "You", p: S.points, me: 1 };
    const all = [...S.pl, me].sort((x, y) => y.p - x.p);
    const yp = new Map(rivals(-1).map((p) => [p.n, p.p]));
    const yr = new Map([...all].map((p) => ({ n: p.n, p: p.me ? (S.py ? S.py.p : p.p) : yp.has(p.n) ? yp.get(p.n) : p.p })).sort((a, b) => b.p - a.p).map((p, i) => [p.n, i + 1]));
    const rows = all.map((p, i) => ({ ...p, r: i + 1, d: (yr.get(p.n) || i + 1) - (i + 1) })).filter((p) => !q || p.n.toLowerCase().includes(q));
    return rows.length ? rows.map((p) => `<div class="pl ${p.me ? "me" : ""}"><span class="pv">#${p.r}<span class="mv ${p.d > 0 ? "up" : p.d < 0 ? "dn" : ""}">${p.d > 0 ? "▲" + p.d : p.d < 0 ? "▼" + -p.d : ""}</span></span>${medal(rankOf(p.p))}<b>${esc(p.n)}${p.me ? " (you)" : ""}${p.real ? " ✦" : ""}</b><span class="mu">${nm(rankOf(p.p))}</span><span class="pv">TROPHIES ${p.p}</span></div>`).join("") : '<div class="empty">No player found.</div>';
  };
  leagueCard = function () {
    refreshPl();
    const cur = TI[rankOf(S.points)].b;
    const allLeagues = [
      ...LG.map(([n, lo], k) => ({ k, n, lo, src: `/assets/ranks/${n.toLowerCase()}_1.png`, unlocked: true })),
      { k: 8, n: "ELITE", lo: 25000, src: "/assets/ranks/special_crystal_unicorn.png", unlocked: S.points >= 25000 },
      { k: 9, n: "MYTHIC", lo: 30000, src: "/assets/ranks/special_golden_lion.png", unlocked: S.points >= 30000 },
    ];
    const visibleLeagues = allLeagues.filter((l) => l.unlocked);
    const fallbackSel = Math.max(0, cur);
    const sel = S.lgSel != null && visibleLeagues.some((l) => l.k === S.lgSel) ? S.lgSel : fallbackSel;
    const selLeague = allLeagues[sel] || allLeagues[0];
    const leagueName = (b) => (allLeagues[b] ? allLeagues[b].n : "Challenger");
    const all = [...S.pl, { n: S.name || "You", p: S.points, me: 1 }];
    const inL = all.filter((p) => TI[rankOf(p.p)].b === sel).sort((a, b) => b.p - a.p);
    const prev = new Map(rivals(-1).map((p) => [p.n, TI[rankOf(p.p)].b]));
    const up = S.pl.filter((p) => prev.has(p.n) && prev.get(p.n) < TI[rankOf(p.p)].b).slice(0, 4);
    return `<div class="card" style="margin-bottom:16px"><h2><span>Leagues</span></h2><div class="lgs">${visibleLeagues.map((l) => `<div class="lgi ${l.k === cur ? "on" : ""} ${l.k === sel ? "sel" : ""}" data-lg="${l.k}" role="button" tabindex="0" aria-label="${esc(l.n)} league, ${all.filter((p) => TI[rankOf(p.p)].b === l.k).length} players"><img class="medal" src="${l.src}" alt="${esc(l.n)} league emblem" style="object-fit:contain"><b>${esc(l.n)}</b><span class="mu">${l.lo}+ TROPHIES</span></div>`).join("")}</div><div class="lgp"><h2><span>${esc(selLeague.n)} league · ${inL.length} player${inL.length == 1 ? "" : "s"}</span></h2>${inL.slice(0, 12).map((p) => `<div class="pl ${p.me ? "me" : ""}"><span class="pv"></span>${medal(rankOf(p.p))}<b>${esc(p.n)}${p.me ? " (you)" : ""}</b><span class="mu">${nm(rankOf(p.p))}</span><span class="pv">TROPHIES ${p.p}</span></div>`).join("") || '<div class="empty">Nobody here yet.</div>'}</div></div>`;
  };

  /* ---------- views: patch pages ---------- */
  const _view = view;
  view = function () {
    let h = _view();
    if (S.page === "prof") {
      h = h.replace(/(<span>Tasks done<\/span><b>)\d+(<\/b>)/, "$1" + doneAll() + "$2");
    }
    if (S.page === "cal") {
      const ev = G.all.filter((e) => !e.app && iso(new Date(e.start)) === S.cd);
      h += `<div class="card"><h2>Google Calendar · ${dl(S.cd)}</h2>${GCAL ? (ev.length ? ev.map((e) => `<div class="item"><div class="t">${esc(e.title)}<div class="mu">${e.allDay ? "All day" : fmtT(pad(new Date(e.start).getHours()) + ":" + pad(new Date(e.start).getMinutes()))}</div></div></div>`).join("") : '<div class="empty">No other events.</div>') : '<div class="empty">Google Calendar is not connected. Open Settings to connect it.</div>'}</div>`;
    }
    if (S.page === "set") {
      const email = U && U.email ? U.email : "No account email available";
      const permission = !window.Notification ? "UNSUPPORTED" : Notification.permission === "granted" ? "ALLOWED" : Notification.permission === "denied" ? "BLOCKED BY BROWSER" : "NOT ENABLED";
      h = `${hero("set","Settings","Account, calendar, reminders, and app preferences.")}
      <div class="settings-layout">
        <section class="card settings-section"><h2>ACCOUNT</h2><div class="settings-kv"><span>Email address</span><b>${esc(email)}</b></div><label class="settings-field">Display name<input id="nm" maxlength="80" value="${esc(S.name || (U && U.user_metadata && (U.user_metadata.full_name || U.user_metadata.name)) || "")}" aria-label="Display name"></label><div class="chips"><button class="btn p" data-save-name>SAVE DISPLAY NAME</button><button class="btn" data-so>SIGN OUT</button></div></section>
        <section class="card settings-section"><h2>GOOGLE CALENDAR</h2><div class="settings-status-row"><span class="status-dot ${GCAL?"is-on":"is-off"}"></span><span class="settings-status-copy">${GCAL?"Connected. Tasks with a time appear in your calendar with reminders.":("Not connected. " + (esc(gcalWhy(GCAL_WHY)) || "Connect Google Calendar so scheduled tasks can appear in your calendar."))}</span><span class="tag">${GCAL?"CONNECTED":"NOT CONNECTED"}</span></div><div class="chips"><button class="btn p" data-gc>${GCAL?"RECONNECT":"CONNECT"}</button><button class="btn" data-calendar-refresh>REFRESH STATUS</button></div></section>
        <section class="card settings-section"><h2>REMINDERS & PUSH NOTIFICATIONS</h2><div class="settings-status-grid"><div class="settings-status-row"><span class="status-dot ${permission==="ALLOWED"?"is-on":permission==="BLOCKED BY BROWSER"?"is-bad":"is-off"}"></span><span>Browser notifications</span><span id="notification-permission-status" class="tag">${permission}</span></div><div class="settings-status-row"><span class="status-dot is-off" id="background-push-dot"></span><span>Background push</span><span id="background-push-status" class="tag">CHECKING</span></div></div>${remindersPanel()}</section>
        <section class="card settings-section"><h2>LOOK & SOUND</h2><p class="mu">Theme</p><div class="seg" style="flex-wrap:wrap;gap:6px"><button data-th="1" aria-pressed="${(S.theme||(S.dark?"dark":"light"))==="dark"}">CHARCOAL</button><button data-th="0" aria-pressed="${(S.theme||(S.dark?"dark":"light"))==="light"}">KRAFT</button><button data-th="cyberpunk" aria-pressed="${S.theme==="cyberpunk"}">NEON GRID</button><button data-th="handwritten" aria-pressed="${S.theme==="handwritten"}">NOTEBOOK</button><button data-th="hw-beige" aria-pressed="${S.theme==="hw-beige"}">PARCHMENT</button><button data-th="hw-mint" aria-pressed="${S.theme==="hw-mint"}">MATCHA</button><button data-th="hw-sky" aria-pressed="${S.theme==="hw-sky"}">CLOUDBOOK</button><button data-th="gloss" aria-pressed="${S.theme==="gloss"}">VELVET PLUM</button><button data-th="gloss-beige" aria-pressed="${S.theme==="gloss-beige"}">WARM LINEN</button><button data-th="gloss-sage" aria-pressed="${S.theme==="gloss-sage"}">EUCALYPTUS</button><button data-th="gloss-midnight" aria-pressed="${S.theme==="gloss-midnight"}">STARLIGHT</button><button data-th="gloss-amber" aria-pressed="${S.theme==="gloss-amber"}">ESPRESSO</button><button data-th="gloss-lavender" aria-pressed="${S.theme==="gloss-lavender"}">IRIS DUSK</button></div><p class="mu" style="margin-top:14px">Accent colour</p><div class="row" style="flex-wrap:wrap;gap:8px">${["#b8c4ff","#5fc3d4","#ff7a9c","#efe6d2","#88b865","#e5cf7e","#e0936f","#9b8ec4","#5c9fa3","#c96f6b","#7ea8be","#a3c977"].map(c=>`<button class="sw" data-ac="${c}" style="background:${c}" aria-label="Accent ${c}" aria-pressed="${document.documentElement.style.getPropertyValue("--ac")==c}"></button>`).join("")}</div><p class="mu" style="margin-top:14px">Sound effects</p><div class="seg"><button data-sn="1" aria-pressed="${S.snd}">ON</button><button data-sn="0" aria-pressed="${!S.snd}">OFF</button></div><p class="mu" style="margin-top:14px">Pet companion</p><div class="seg"><button data-pet-set-enabled="1" aria-pressed="${!(S.pet&&S.pet.enabled===false)}">ON</button><button data-pet-set-enabled="0" aria-pressed="${!!(S.pet&&S.pet.enabled===false)}">OFF</button></div></section>
        <section class="card settings-section"><h2>ADD YOUR SONG</h2><p class="mu">Upload a song to play automatically whenever you open the app.</p>${(()=>{const sg=(typeof userSongState==="function")?userSongState():{name:"",autoPlay:true,volume:0.45};const isPlaying=!!(typeof USER_SONG_AUDIO!=="undefined"&&USER_SONG_AUDIO&&!USER_SONG_AUDIO.paused&&sg.name);return`<div style="display:grid;gap:12px;margin-top:10px"><div style="font-size:13px;color:var(--fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${sg.name?`♪ ${esc(sg.name)}`:"<span class=\"mu\">No song added yet (MP3, WAV, OGG, M4A)</span>"}</div><div class="chips" style="margin:0"><label class="btn p" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">${sg.name?"CHANGE SONG":"ADD YOUR SONG"}<input id="user-song-input" type="file" accept="audio/*" style="display:none"></label>${sg.name?`<button type="button" class="btn" data-user-song-toggle>${isPlaying?"PAUSE":"PLAY"}</button><button type="button" class="btn danger" data-user-song-remove>REMOVE</button>`:""}</div>${sg.name?`<div class="row" style="align-items:center;gap:12px;flex-wrap:wrap"><label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--mu);cursor:pointer"><input type="checkbox" data-user-song-autoplay ${sg.autoPlay?"checked":""}> Auto-play on open</label><label style="display:inline-flex;align-items:center;gap:8px;font-size:12px;color:var(--mu);flex:1;min-width:140px">Vol <input id="user-song-volume" type="range" min="0" max="100" value="${Math.round(sg.volume*100)}" style="flex:1"></label></div>`:""}</div>`})()}</section>
        <section class="card settings-section"><h2>DATA MANAGEMENT</h2><p class="mu">Download a portable backup of tasks, habits, goals, journal entries, activity, and skill progress. Reset is destructive and requires confirmation.</p><div class="chips"><button class="btn" data-export-data>EXPORT MY DATA</button><button class="btn" data-rs>DELETE ALL MY DATA</button></div></section>
      </div>`;
    }
    return h;
  };

  /* ---------- clicks and inputs for the new controls ---------- */
  document.addEventListener("click", async (e) => {
    const lg = e.target.closest("[data-lg]"); if (lg) { S.lgSel = +lg.dataset.lg; return render(); }
    const b = e.target.closest("button"); if (!b) return; const D = b.dataset;
    if (D.journalPrev !== undefined || D.journalNext !== undefined) { /* handled by the main journal event handler */ return; }
    if (D.calendarRefresh !== undefined) { await loadGev(TODAY, plusD(TODAY, 21)); toast(GCAL ? "Google Calendar is connected" : "Google Calendar is not connected"); return render(); }
    if (D.saveName !== undefined) { const input = document.querySelector("#nm"), name = String(input && input.value || "").trim().slice(0,80); if (!name) return toast("Display name cannot be empty"); S.name = name; if (SB && SESSION) { try { const { error } = await SB.auth.updateUser({ data: { display_name: name, full_name: name, name } }); if (error) throw error; if (U) U.user_metadata = { ...(U.user_metadata || {}), display_name:name, full_name:name, name }; } catch (error) { console.warn("Display name metadata update failed", error); toast("Saved locally; account profile could not be updated right now"); save(); await flush(); return render(); } } save(); await flush(); toast("Display name saved"); return render(); }

    if (D.so !== undefined) { await flush(); await SB.auth.signOut(); return location.reload(); }
    if (D.gc !== undefined) return window.__login();
    if (D.nt !== undefined) { e.preventDefault(); return enablePushNotifications(); }
    if (D.tour !== undefined) return tour(+D.tour);
    if (D.tourBack !== undefined) return tour(Math.max(0, Number(document.querySelector("#onboarding .onboarding-step")?.textContent.match(/STEP (\d+)/)?.[1] || 1)-2));
    if (D.tourSkip !== undefined) return finishOnboarding();
    if (D.tourDot !== undefined) return tour(Number(D.tourDot));
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.getElementById("onboarding")) { finishOnboarding(); return; } if ((e.key === "Enter" || e.key === " ") && e.target.dataset && e.target.dataset.lg !== undefined) { e.preventDefault(); S.lgSel = +e.target.dataset.lg; render(); } });
  document.addEventListener("change", (e) => {
    const id = e.target.id || "";
    if (id === "nm") { S.name = e.target.value.trim().slice(0, 40) || S.name; save(); }
  });

  /* ---------- tour, notifications, auth ---------- */
  const TOUR = [
    "Create tasks with skill categories, priorities, and target times, and track everything on your calendar.",
    "Track your progress across 6 core skill nodes: Academics, Tech, Communication, Mindset, Fitness, and Personality.",
    "Complete To-Do tasks and habit ticks to gain rank trophies and extend daily streaks.",
    "Level up sub-skills to automatically scale your overall profile rank from Bronze to higher tiers!"
  ];
  function finishOnboarding() {
    try { localStorage.setItem("hasSeenOnboarding", "true"); } catch (_) {}
    S.tour = true; save();
    const d = document.getElementById("onboarding");
    if (d) { d.classList.add("onboarding-closing"); setTimeout(() => { if (d.isConnected) d.remove(); document.body.classList.remove("onboarding-open"); }, 340); }
    else document.body.classList.remove("onboarding-open");
  }
  function tour(i) {
    if (i >= TOUR.length || i < 0) return finishOnboarding();
    const existing = document.getElementById("onboarding"); if (existing) existing.remove();
    document.body.classList.add("onboarding-open");
    const titles = ["PLAN YOUR DAY", "BUILD SIX CORE SKILLS", "TRACK HABITS & EARN REWARDS", "LEVEL UP YOUR PROFILE"];
    const d = document.createElement("div"); d.id = "onboarding"; d.className = "onboarding-overlay"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", `Onboarding step ${i+1} of 4`);
    d.innerHTML = `<div class="onboarding-panel"><div class="onboarding-brand"><span class="onboarding-star">★</span> LEVEL UP</div><div class="onboarding-step">STEP ${i+1} OF 4</div><h1 class="onboarding-title">${titles[i]}</h1><p class="onboarding-copy">${esc(TOUR[i])}</p><div class="onboarding-dots" role="group" aria-label="Tutorial steps">${TOUR.map((_,n)=>`<button type="button" data-tour-dot="${n}" aria-label="Go to step ${n+1}" aria-current="${n===i?"true":"false"}"></button>`).join("")}</div><div class="onboarding-actions"><button type="button" class="onboarding-quiet" data-tour-skip>SKIP TUTORIAL</button><div class="row"><button type="button" class="onboarding-quiet" data-tour-back ${i===0?"disabled":""}>BACK</button><button type="button" class="btn p onboarding-next" data-tour="${i+1}">${i===TOUR.length-1?"GET STARTED":"NEXT →"}</button></div></div></div>`;
    document.body.append(d); d.querySelector("[data-tour]").focus();
  }
  function pushKeyBytes(base64String) {
    const padding = "=".repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  async function enablePushNotifications() {
    if (!("Notification" in window)) return toast("This browser does not support notifications.");
    let permission;
    try { permission = await Notification.requestPermission(); }
    catch { return toast("Could not request notification permission."); }
    if (permission !== "granted") return toast("Notifications were not allowed in browser settings.");
    S.reminderSettings = { leadMinutes: 10, dailyEnabled: false, dailyTime: "20:00", ...(S.reminderSettings || {}), enabled: true };
    save();
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      toast("Notifications are enabled while Level Up is open; this browser does not support background push.");
      return;
    }
    try {
      const keyResult = await fetch("/api/push/key", { cache: "no-store" });
      const pushConfig = await keyResult.json();
      if (!pushConfig.publicKey) {
        toast("Browser alerts enabled. Add VAPID keys on the server to enable background reminders.");
        render();
        return;
      }
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: pushKeyBytes(pushConfig.publicKey),
        });
      }
      const saved = await api("/api/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: subscription.toJSON(), timezone: TZ }) });
      if (!saved.ok) {
        let problem = {}; try { problem = await saved.json(); } catch {}
        throw new Error(problem.error || "Could not save background notification settings.");
      }
      if (!pushConfig.configured) {
        toast("Push subscription saved. Finish server VAPID and scheduler setup to receive reminders while closed.");
        render();
        return;
      }
      const test = await api("/api/push/test", { method: "POST", body: "{}" });
      if (test.ok) toast("Background notifications enabled. A test notification is on its way.");
      else toast("Subscription saved, but the test push failed. Check server VAPID settings.");
      render();
    } catch (error) {
      console.error("Could not enable background notifications.", error);
      toast(error && error.message ? String(error.message).slice(0, 160) : "Could not enable background notifications.");
    }
  }

  async function disablePushNotifications() {
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      if (!subscription) { toast("No background push subscription is active on this browser."); return; }
      const removed = await api("/api/push/subscribe?endpoint=" + encodeURIComponent(subscription.endpoint), { method: "DELETE" });
      if (!removed.ok) throw new Error("Could not remove the server subscription.");
      await subscription.unsubscribe();
      toast("Background push disabled. In-browser reminders are unchanged.");
      render();
    } catch (error) {
      console.error("Could not disable background notifications.", error);
      toast(error && error.message ? String(error.message).slice(0, 160) : "Could not disable background push.");
    }
  }
  window.__enablePushNotifications = enablePushNotifications;
  window.__disablePushNotifications = disablePushNotifications;

  const VIBE_NOTIFS = [
    { title: "Did you tick your boxes today? ✅", body: "A few taps now keep your momentum alive. Don't leave today blank." },
    { title: "Your to-do list is waiting 📋", body: "Plan your next move—assign your tasks and own the day." },
    { title: "Ready to lock in? 🎯", body: "One focused session beats three distracted hours. Start a timer?" },
    { title: "Your streak is hanging by a thread 🔥", body: "Don't let your hard work reset—check off your habits if they're done." },
    { title: "Level Up misses you ✨", body: "Your progress is right where you left it. Jump back in and claim today's XP." },
    { title: "Small wins stack fast ⚡", body: "Even one completed task today counts. Knock something easy off your list." },
    { title: "Quick check-in: how's the day going? 🌙", body: "Log your habits, sip some water, and give yourself credit for showing up." },
    { title: "Future you is cheering for you 🏆", body: "Stay consistent for just 15 minutes today—your future rank will thank you." },
    { title: "Don't break the chain 🔗", body: "Consistency is your superpower. Check in before the day wraps up." },
    { title: "Unfinished quests nearby 🗡️", body: "You've got trophies waiting on the table. Hop in and clear your board." },
  ];
  window.__levelUpNotifs = VIBE_NOTIFS;
  function pickVibeNotif(seedStr) {
    let h = 0;
    const s = String(seedStr || TODAY);
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return VIBE_NOTIFS[h % VIBE_NOTIFS.length];
  }
  function notifTick() {
    if (!("Notification" in window) || Notification.permission !== "granted" || S.scr !== "app") return;
    const n = new Date(), nmin = n.getHours() * 60 + n.getMinutes(), rs = S.reminderSettings || {};
    if (rs.enabled) {
      const lead = [0, 5, 10, 15, 30].includes(Number(rs.leadMinutes)) ? Number(rs.leadMinutes) : 10;
      S.tasks.forEach((t) => {
        if (t.done || t.fail || t.date !== TODAY || !t.time) return;
        const offsets = [...new Set([lead, 0])];
        offsets.forEach((k) => {
          const target = hm(t.time) - k;
          const key = t.id + ":" + k + ":" + TODAY;
          if (nmin >= target && nmin <= target + 10 && !NF.has(key)) {
            NF.add(key);
            new Notification(k && k > 0 ? "In " + k + " min: " + t.t : "Now: " + t.t, { body: span(t), icon: "/icon-192.png", badge: "/icon-192.png" });
          }
        });
      });
    }
    if (rs.dailyEnabled) {
      const dailyTime = typeof rs.dailyTime === "string" && /^\d{2}:\d{2}$/.test(rs.dailyTime) ? hm(rs.dailyTime) : 1200;
      if (nmin >= dailyTime && S.ms !== TODAY) {
        S.ms = TODAY;
        const msg = pickVibeNotif(TODAY + ":" + (S.name || ""));
        new Notification(msg.title, { body: msg.body, icon: "/icon-192.png", badge: "/icon-192.png" });
        save();
      }
    }
  }
  setInterval(notifTick, 30000);
  setTimeout(notifTick, 4000);
  setInterval(() => { if (iso(new Date()) !== TODAY) location.reload(); }, 60000);

  window.__login = async function () {
    if (!SB) return toast("Not connected to the server yet.");
    await SB.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/", scopes: "https://www.googleapis.com/auth/calendar", queryParams: { access_type: "offline", prompt: "consent" } } });
  };
  window.__reset = async function () {
    if (!confirm("Delete ALL your tasks, habits, journal and progress? This cannot be undone.")) return;
    if (SB && U) {
      try {
        const { error } = await SB.from("user_state").delete().eq("user_id", U.id);
        if (error) throw error;
        const xpResponse = await api("/api/xp/profile", { method: "DELETE", body: JSON.stringify({}) });
        if (!xpResponse.ok) throw new Error("Could not reset your secure XP profile");
      } catch (e) {
        console.error("Level Up data reset failed.", e);
        return toast("Could not reset all data. Check your connection and try again.");
      }
    }
    try {
      const key = pendingKey(); if (key) localStorage.removeItem(key);
      localStorage.removeItem(typeof LS === "string" ? LS : "levelup.v3");
      localStorage.removeItem(typeof DEMO_BACKUP_LS === "string" ? DEMO_BACKUP_LS : "levelup.demo.backup.v1");
      if (typeof indexedDB !== "undefined") { try { indexedDB.deleteDatabase("levelup.library.v1"); } catch (_) {} }
    } catch (e) {}
    freshState();
    READY = false; location.reload();
  };
  async function saveToken(s) {
    if (!s || !s.provider_refresh_token || !SESSION || !SESSION.access_token) return;
    try {
      const r = await api("/api/gcal/token", { method: "POST", body: JSON.stringify({
        refresh_token: s.provider_refresh_token,
        access_token: s.provider_token || null,
        expires_at: new Date(Date.now() + 3300e3).toISOString()
      }) });
      if (!r.ok) {
        const detail = await r.json().catch(() => ({}));
        console.warn("Google Calendar credentials could not be stored on the server:", detail.error || r.status);
      }
    } catch (e) { console.warn("Google Calendar credential save failed.", e); }
  }
  async function loadReal(applyPoints = true) {
    if (!SB || !SESSION || !U) return null;
    try {
      const month = (typeof localToday === "function" ? localToday() : TODAY).slice(0, 7);
      const response = await api(`/api/xp/leaderboard?month=${encodeURIComponent(month)}`, { method: "GET" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Leaderboard is unavailable");
      G.real = Array.isArray(result.players) ? result.players.map((r) => ({ n: String(r.n || "Player"), p: Math.max(0, Number(r.p) || 0), real: 1 })) : [];
      let changed = false;
      if (applyPoints && result.me && (!result.me.season_month || result.me.season_month === (S.activeSeasonMonth || month))) {
        changed = applyXpProfile(result.me, true);
      }
      if (S.scr === "app" && (S.page === "rk" || changed)) render();
      return result.me || null;
    } catch (e) { console.warn("Secure leaderboard load failed.", e); return null; }
  }

  async function afterLogin() {
    U = SESSION.user;
    S.name = (U.user_metadata && (U.user_metadata.full_name || U.user_metadata.name)) || (U.email || "").split("@")[0];
    await saveToken(SESSION);
    let row = null, loadFailed = false;
    try {
      const r = await SB.from("user_state").select("state,revision,updated_at").eq("user_id", U.id).maybeSingle();
      if (r.error) throw r.error;
      row = r.data || null;
    } catch (e) {
      // Keep older deployments readable until the user applies the revised SQL migration.
      console.warn("Revision column unavailable; trying the existing state schema", e);
      try {
        const legacy = await SB.from("user_state").select("state,updated_at").eq("user_id", U.id).maybeSingle();
        if (!legacy.error) row = legacy.data ? { ...legacy.data, revision: 1 } : null;
        else { loadFailed = true; console.warn("Could not load saved state", legacy.error); }
      } catch (legacyError) { loadFailed = true; console.warn("Could not load saved state", legacyError); }
    }
    const googleName = S.name, pending = readPending();
    if (row && row.state && row.state.S) {
      refreshSyncBase(row.state, row.revision || 1);
      if (pending && pending.state && pending.state.S) applyRemoteState(merge3(pending.base || row.state, pending.state, row.state));
      else applyState(row.state);
    } else if (pending && pending.state && pending.state.S) {
      // Restore a locally cached draft first if the server is unavailable or the first save never completed.
      applyRemoteState(pending.state);
      BASE = pending.base ? clone(pending.base) : null;
      REV = Number(pending.revision) || 0;
      lastJson = BASE ? stableStringify(BASE) : "";
    } else { freshState(); REV = 0; BASE = null; lastJson = ""; }
    if (loadFailed) console.warn("Using cached progress until the server is reachable.");
    if (!S.name || (row && row.state && !row.state.S.name)) S.name = googleName;
    normalise(); closeDays();
    READY = true;
    // Fetch the server XP profile before rolling over the season so finished months record real trophies.
    const serverMe = await loadReal(false);
    if (serverMe && (!serverMe.season_month || serverMe.season_month === S.activeSeasonMonth)) {
      const pts = Number(serverMe.points);
      if (Number.isFinite(pts) && pts >= 0) S.points = Math.max(0, Math.min(10000000, Math.floor(pts)));
    }
    if (typeof runDailyMaintenance === "function") runDailyMaintenance();
    if (serverMe && (!serverMe.season_month || serverMe.season_month === S.activeSeasonMonth)) {
      applyXpProfile(serverMe, false);
    }
    // closeDays/normalise/season rollover can make intentional local changes; the first save uses the row revision.
    save(); flush(); startStateSync(); setInterval(() => loadReal(true), 120000);
    loadGev(TODAY, plusD(TODAY, 21)).then(() => { if (S.scr === "app") render(); syncCal(); });
  }
  async function boot() {
    const t0 = Date.now(); let cfg = {};
    try { cfg = await (await fetch("/api/config")).json(); } catch (e) {}
    if (cfg.url && window.supabase) {
      SB = window.supabase.createClient(cfg.url, cfg.anon, { auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } });
      SB.auth.onAuthStateChange((ev, s) => { SESSION = s; if (s && s.provider_refresh_token) saveToken(s); });
      try { const { data } = await SB.auth.getSession(); SESSION = data.session; } catch (e) {}
      if (SESSION) { try { await afterLogin(); } catch (e) { console.error(e); } }
    }
    setTimeout(() => {
      S.scr = SESSION && READY ? "app" : "login";
      let showTour = false;
      if (S.scr === "app") { let seen = false; try { seen = localStorage.getItem("hasSeenOnboarding") === "true"; } catch (_) { seen = !!S.tour; } if (!seen) { showTour = true; tour(0); } }
      // body.onboarding-open hides #app so a first-time user sees the tutorial before the dashboard.
      render();
      if (showTour) { const first = document.querySelector("#onboarding [data-tour]"); if (first) first.focus(); }
    }, Math.max(0, 1500 - (Date.now() - t0)));
  }

  const st = document.createElement("style");
  st.textContent = ".lgi[data-lg]{cursor:pointer;transition:transform .2s,box-shadow .2s}.lgi[data-lg]:hover{transform:translateY(-4px) scale(1.05)}.lgi.sel{outline:2px solid var(--ac);outline-offset:3px}.lgp{margin-top:16px}.mv{font-size:11px;margin-left:6px}.mv.up{color:var(--good)}.mv.dn{color:var(--bad)}.settings-layout{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}.settings-section{min-width:0;border-radius:12px;background:rgba(15,14,23,.62);border:1px solid var(--bd);box-shadow:0 10px 30px rgba(0,0,0,.12)}.settings-kv,.settings-status-row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid var(--ln)}.settings-kv span{color:var(--mu)}.settings-kv b{overflow-wrap:anywhere}.settings-field,.settings-time-label{display:block;margin-top:14px;color:var(--mu);font-size:12px}.settings-field input,.settings-time-label input{display:block;width:100%;margin-top:6px}.settings-fields-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px}.settings-check{display:flex;gap:8px;align-items:center;margin-top:14px;color:var(--mu);font-size:13px}.settings-check input{width:16px;accent-color:var(--ac)}.settings-status-grid{display:grid;gap:4px}.settings-status-row .tag{margin-left:auto}.status-dot{width:8px;height:8px;border-radius:50%;background:#656172;box-shadow:0 0 0 3px rgba(101,97,114,.12);flex:0 0 8px}.status-dot.is-on{background:#6fd3a0;box-shadow:0 0 10px rgba(111,211,160,.5)}.status-dot.is-off{background:#8f8a9d}.status-dot.is-bad{background:#ff7075;box-shadow:0 0 10px rgba(255,112,117,.4)}.settings-status-copy{flex:1;min-width:160px}.settings-section> .card{background:rgba(255,255,255,.025);border-radius:9px}.settings-section select{width:100%!important}@media(max-width:760px){.settings-layout{grid-template-columns:1fr}.settings-fields-grid{grid-template-columns:1fr}}";
  document.head.append(st);
  render = (function (r) { return function () { if (READY) refreshPl(); return r.apply(this, arguments); }; })(render);
  async function refreshSettingsStatus() {
    const perm = document.getElementById("notification-permission-status");
    if (perm) { const v = !window.Notification ? "UNSUPPORTED" : Notification.permission === "granted" ? "ALLOWED" : Notification.permission === "denied" ? "BLOCKED BY BROWSER" : "NOT ENABLED"; perm.textContent = v; }
    const badge = document.getElementById("background-push-status"), dot = document.getElementById("background-push-dot");
    if (!badge) return;
    let label = "NOT ENABLED", on = false;
    try { if ("serviceWorker" in navigator && "PushManager" in window) { const reg = await navigator.serviceWorker.getRegistration("/"); const sub = reg && await reg.pushManager.getSubscription(); on = !!sub; label = on ? "ENABLED" : "NOT ENABLED"; } else label = "UNSUPPORTED"; } catch (_) { label = "UNAVAILABLE"; }
    if (document.getElementById("background-push-status") !== badge) return;
    badge.textContent = label; if (dot) dot.className = "status-dot " + (on ? "is-on" : label === "UNSUPPORTED" ? "is-bad" : "is-off");
  }
  const _renderSettingsStatus = render;
  render = function () { const result = _renderSettingsStatus.apply(this, arguments); if (S.page === "set") setTimeout(refreshSettingsStatus, 80); return result; };
  boot();
})();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
