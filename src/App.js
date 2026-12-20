/* eslint-disable no-inner-declarations */
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";


// ════════════════════════════════════════════════════════════════════════════
// STORAGE - safe localStorage wrapper (never throws)
// ════════════════════════════════════════════════════════════════════════════
const KEYS = {
  EXPENSES:   "myspendr_expenses_v3",
  BUDGET:     "myspendr_budget_v3",
  CATEGORIES: "myspendr_categories_v3",
  STREAK:     "myspendr_streak_v3",
  THEME:      "myspendr_theme_v3",
  RECURRING:  "myspendr_recurring_v1",
  POT:        "myspendr_pot_v3",
  DISMISS:    "myspendr_dismiss_v1",
  PIN:        "myspendr_pin_v1",
  NOTIF:      "myspendr_notif_v1",
  EMI:        "myspendr_emi_v1",
  USER:       "myspendr_user_v1",
  NOTIF_LOG:  "myspendr_notif_log_v1",
  GOALS:      "myspendr_goals_v1",
  BIO_CRED:   "myspendr_bio_cred_v1",
  SHIELD:     "myspendr_shield_v1",
  NOSPEND:    "myspendr_nospend_v1",
  BANKS:      "myspendr_banks_v1",
  AVATAR:     "myspendr_avatar_v1",
  FRIENDS:    "myspendr_friends_v1",
  SPLITS:     "myspendr_splits_v1",
  THEME_STYLE:"myspendr_theme_style_v1",
  PRIVACY:    "myspendr_privacy_v1",
  HIDE_ON_OPEN: "myspendr_hide_on_open_v1",
  ALERT_PREFS:  "myspendr_alert_prefs_v1",
  TRAVEL_MODE:"myspendr_travel_mode_v1",
  CARDS:      "myspendr_cards_v1",
  ACTIVITY:   "myspendr_activity_v1",
  PIN_SKIP:   "myspendr_pin_skip_v1",
  BACKUP_META:"myspendr_backup_meta_v1",
  ONBOARD:    "myspendr_onboard_v1",
  NW_HISTORY: "myspendr_nw_history_v1",
  MY_UPI:     "myspendr_upi_v1",
  THEME2_SEEN:"myspendr_theme2_seen_v1",
  TIER:       "myspendr_tier_v1",
};

// ════════════════════════════════════════════════════════════════════════════
// POKÉMON STARTER SYSTEM
// ════════════════════════════════════════════════════════════════════════════
function storageGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (e) { console.warn(`[storage] write failed for "${key}":`, e.message); }
}
function storageRemove(key) {
  try { localStorage.removeItem(key); }
  catch (e) { console.warn(`[storage] remove failed for "${key}":`, e.message); }
}

// FIX: ids were generated with Date.now(), which collides whenever two records
// are created inside the same millisecond (paying two reminders back-to-back,
// bulk-adding rows). Collided ids make edit/delete hit the wrong record.
let _uidCounter = 0;
function uid() {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch { /* fall through */ }
  _uidCounter += 1;
  return `${Date.now().toString(36)}-${_uidCounter.toString(36)}-${Math.random().toString(36).slice(2,8)}`;
}

// ════════════════════════════════════════════════════════════════════════════
// SCHEMA SANITIZERS
// ════════════════════════════════════════════════════════════════════════════
// FIX: storageGet only guarded against malformed JSON, never against data
// written by an older version with a different shape. Reading a legacy record
// and then calling e.g. `streak.loggedDates.includes(...)` threw during render
// and white-screened the app permanently, because the bad data stayed on disk.
// Every read now passes through a sanitizer that guarantees the expected shape.
const RECUR_FREQ_SAFE = ["Monthly", "Weekly", "Yearly"];

// ── CARD CHROME ─────────────────────────────────────────────────────────────
// Retro cards share one visual language: thick ink outline, hard offset
// shadow, square corners. Derived in one place so a card looks the same
// wherever it is rendered.
const RETRO_RUNTIME = { ink: "#0E1C54" };
function rShadow(n = 4) { return `${n}px ${n}px 0px 0px ${RETRO_RUNTIME.ink}`; }
function cardChrome(isRetro, border) {
  return {
    width:  isRetro ? "2.5px" : "1px",
    border: `${isRetro ? "2.5px" : "1px"} solid ${border}`,
    shadow: isRetro ? rShadow() : "none",
    radius: isRetro ? 0 : 16,
  };
}

// Money is kept to 2 decimals at every write so repeated splits, refunds and
// currency conversions can't accumulate floating-point dust (0.1 + 0.2 …).
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
// "₹1.58L", "₹15.4K", "₹2.1Cr" for small tiles.
function compactINR(n) {
  const v = Math.round(Number(n) || 0), a = Math.abs(v), s = v < 0 ? "-" : "";
  const trim = x => x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2).replace(/\.?0+$/, "");
  if (a >= 1e7) return `${s}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${s}₹${trim(a / 1e5)}L`;
  if (a >= 1e3) return `${s}₹${trim(a / 1e3)}K`;
  return `${s}₹${a}`;
}
function asArray(v)  { return Array.isArray(v) ? v : []; }
function asObject(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
function asNumber(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function asFreq(v)   { return RECUR_FREQ_SAFE.includes(v) ? v : "Monthly"; }

function sanitizeStreak(raw) {
  const o = asObject(raw);
  const dates = asArray(o.loggedDates).filter(d => typeof d === "string");
  return {
    count: Math.max(0, asNumber(o.count, 0)),
    lastDate: typeof o.lastDate === "string" ? o.lastDate : null,
    loggedDates: [...new Set(dates)].sort(),
    longestStreak: Math.max(0, asNumber(o.longestStreak, 0)),
  };
}
function sanitizeExpenses(raw) {
  return asArray(raw)
    .filter(e => e && typeof e === "object" && typeof e.date === "string")
    .map(e => ({
      ...e,
      id: e.id != null ? e.id : uid(),
      amount: round2(Math.max(0, asNumber(e.amount, 0))),
      category: typeof e.category === "string" ? e.category : "Others",
      note: typeof e.note === "string" ? e.note : "",
      paySource: typeof e.paySource === "string" ? e.paySource : "bank",
      // Travel mode foreign-currency fields - only meaningful when trip is set.
      // amount above always stays the INR-converted value so budgets/streaks/
      // charts never need to know about currencies.
      fxCurrency: typeof e.fxCurrency === "string" && e.fxCurrency ? e.fxCurrency : null,
      fxAmount: e.fxCurrency ? Math.max(0, asNumber(e.fxAmount, 0)) : null,
      fxRate: e.fxCurrency ? Math.max(0, asNumber(e.fxRate, 0)) : null,
    }));
}
function sanitizeBanks(raw) {
  const list = asArray(raw)
    .filter(b => b && typeof b === "object" && b.id != null)
    .map(b => ({
      id: b.id,
      name: typeof b.name === "string" && b.name.trim() ? b.name : "Bank",
      finish: typeof b.finish === "string" ? b.finish : "",
      last4: typeof b.last4 === "string" && /^\d{4}$/.test(b.last4) ? b.last4 : "",
      balance: Math.max(0, asNumber(b.balance, 0)),
      isDefault: !!b.isDefault,
    }));
  if (list.length === 0) return [{ id: 1, name: "Primary Bank", balance: 0, isDefault: true }];
  if (!list.some(b => b.isDefault)) list[0] = { ...list[0], isDefault: true };
  return list;
}
function sanitizePot(raw, defaults) {
  // Gold used to be grams × a rate typed by hand, which went stale. Its value
  // is now folded into Investments once, so net worth doesn't change.
  if (raw && typeof raw === "object" && asNumber(raw.goldGrams, 0) > 0 && asNumber(raw.goldRate, 0) > 0) {
    raw = { ...raw, investments: asNumber(raw.investments, 0) + Math.round(asNumber(raw.goldGrams, 0) * asNumber(raw.goldRate, 0)), goldGrams: 0, goldRate: 0 };
  }
  const o = asObject(raw);
  return {
    ...defaults, ...o,
    usableCash:  Math.max(0, asNumber(o.usableCash, 0)),
    savings:     Math.max(0, asNumber(o.savings, 0)),
    investments: Math.max(0, asNumber(o.investments, 0)),

    incomes: asArray(o.incomes).filter(i => i && typeof i === "object").map(i => ({
      id: i.id != null ? i.id : uid(),
      label: typeof i.label === "string" ? i.label : "Income",
      amount: Math.max(0, asNumber(i.amount, 0)),
      frequency: asFreq(i.frequency),
      active: i.active !== false,
      // These two were silently dropped on every reload before, which reset
      // the "already credited this month" guard.
      creditedMonths: [...new Set(asArray(i.creditedMonths).filter(m => typeof m === "string"))].slice(-36),
      autoDay: Math.max(0, Math.min(28, Math.round(asNumber(i.autoDay, 0)))),
    })),
    extras: asArray(o.extras)
      .filter(e => e && typeof e === "object" && typeof e.date === "string")
      .map(e => ({ ...e, id: e.id != null ? e.id : uid(), amount: Math.max(0, asNumber(e.amount, 0)) })),
  };
}
function sanitizeEmis(raw) {
  return asArray(raw).filter(l => l && typeof l === "object").map(l => ({
    ...l,
    id: l.id != null ? l.id : uid(),
    name: typeof l.name === "string" ? l.name : "Loan",
    principal: Math.max(0, asNumber(l.principal, 0)),
    rate: Math.max(0, asNumber(l.rate, 0)),
    tenure: Math.max(1, Math.round(asNumber(l.tenure, 1))),
    emi: Math.max(0, asNumber(l.emi, 0)),
    dueDay: Math.max(1, Math.min(28, Math.round(asNumber(l.dueDay, 5)))),
    paidMonths: [...new Set(asArray(l.paidMonths).filter(m => typeof m === "string"))],
  }));
}
function sanitizeCards(raw) {
  return asArray(raw).filter(c => c && typeof c === "object").map(c => ({
    ...c,
    id: c.id != null ? c.id : uid(),
    name: typeof c.name === "string" && c.name.trim() ? c.name : "Credit card",
    finish: typeof c.finish === "string" ? c.finish : "",
    last4: typeof c.last4 === "string" && /^\d{4}$/.test(c.last4) ? c.last4 : "",
    limit: Math.max(0, asNumber(c.limit, 0)),
    outstanding: Math.max(0, asNumber(c.outstanding, 0)),
    billDay: Math.max(1, Math.min(28, Math.round(asNumber(c.billDay, 1)))),
    dueDay: Math.max(1, Math.min(28, Math.round(asNumber(c.dueDay, 20)))),
    rewardRate: Math.max(0, Math.min(100, asNumber(c.rewardRate, 0))),
    minMetMonths: [...new Set(asArray(c.minMetMonths).filter(m => typeof m === "string"))],
    payments: asArray(c.payments)
      .filter(p => p && typeof p === "object" && typeof p.date === "string")
      .map(p => ({
        id: p.id != null ? p.id : uid(),
        amount: Math.max(0, asNumber(p.amount, 0)),
        date: p.date,
        source: typeof p.source === "string" ? p.source : "bank",
        cycle: typeof p.cycle === "string" ? p.cycle : p.date.slice(0, 7),
      }))
      .slice(-60),
  }));
}
// Activity log: money movements that aren't expenses (manual adjustments,
// transfers, refunds, card payments, goal moves, imports).
function sanitizeActivity(raw) {
  return asArray(raw)
    .filter(a => a && typeof a === "object" && typeof a.kind === "string")
    .map(a => ({
      id: a.id != null ? a.id : uid(),
      ts: asNumber(a.ts, 0),
      date: typeof a.date === "string" ? a.date : "",
      kind: a.kind,
      amount: round2(Math.max(0, asNumber(a.amount, 0))),
      from: typeof a.from === "string" ? a.from : "",
      to: typeof a.to === "string" ? a.to : "",
      note: typeof a.note === "string" ? a.note : "",
    }))
    .slice(0, 500);
}
const ACTIVITY_META = {
  adjust:   { icon:"edit",     label:"Balance adjusted" },
  transfer: { icon:"repeat",   label:"Transfer" },
  in:       { icon:"download", label:"Money in" },
  refund:   { icon:"refund",   label:"Refund" },
  card:     { icon:"card",     label:"Card payment" },
  move:     { icon:"bank",     label:"Moved" },
  goal:     { icon:"target",   label:"Goal" },
  import:   { icon:"file",     label:"Statement import" },
};
const UPI_RE = /^[\w.\-]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,63}$/;
function upiLink(vpa, name, amount, note) {
  return `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(name || "")}&am=${round2(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(String(note || "").slice(0, 40))}`;
}
function sanitizeRecurring(raw) {
  return asArray(raw).filter(r => r && typeof r === "object").map(r => ({
    ...r,
    id: r.id != null ? r.id : uid(),
    name: typeof r.name === "string" ? r.name : "Bill",
    amount: Math.max(0, asNumber(r.amount, 0)),
    frequency: asFreq(r.frequency),
    paid: asArray(r.paid).filter(d => typeof d === "string"),
  }));
}
function sanitizeCategories(raw, paletteLen) {
  let list = asArray(raw);
  if (list.length > 0 && typeof list[0] === "string") {
    list = list.map((name, i) => ({ name, colorIdx: i % paletteLen }));
  }
  const seen = new Set();
  return list
    .filter(c => c && typeof c === "object" && typeof c.name === "string" && c.name.trim())
    .map((c, i) => ({
      name: c.name,
      colorIdx: Number.isFinite(Number(c.colorIdx)) ? Number(c.colorIdx) : i % paletteLen,
      excludeFromBudget: !!c.excludeFromBudget,
      limit: Math.max(0, asNumber(c.limit, 0)),   // optional monthly cap for this category
      icon: typeof c.icon === "string" && c.icon ? c.icon : "",
    }))
    .filter(c => (seen.has(c.name) ? false : (seen.add(c.name), true)));
}
function sanitizeGoals(raw) {
  return asArray(raw).filter(g => g && typeof g === "object").map(g => ({
    ...g,
    id: g.id != null ? g.id : uid(),
    name: typeof g.name === "string" ? g.name : "Goal",
    target: Math.max(0, asNumber(g.target, 0)),
    // `saved` is money actually set aside for this specific goal. Goals created
    // before this existed measured progress against the shared savings pot, so
    // they start from zero.
    saved: Math.max(0, asNumber(g.saved, 0)),
    contributions: asArray(g.contributions)
      .filter(c => c && typeof c === "object" && typeof c.date === "string")
      .map(c => ({
        id: c.id != null ? c.id : uid(),
        amount: asNumber(c.amount, 0),
        date: c.date,
        source: typeof c.source === "string" ? c.source : "bank",
      }))
      .slice(-50),
  }));
}

// Total money parked across every goal. Savings can never drop below this
// without releasing a goal first.
function totalAllocated(goals) {
  return asArray(goals).reduce((sum, g) => sum + (Number(g.saved) || 0), 0);
}

// How much to put aside per week/month to land a dated goal on time.
function goalPacing(goal, todayStr) {
  const remaining = Math.max(0, (Number(goal.target) || 0) - (Number(goal.saved) || 0));
  if (!goal.deadline || remaining === 0) return null;
  const days = Math.round((new Date(goal.deadline + "T00:00:00") - new Date(todayStr + "T00:00:00")) / 86400000);
  if (days <= 0) return { days, overdue: true, remaining, perWeek: remaining, perMonth: remaining };
  return {
    days,
    overdue: false,
    remaining,
    perWeek: Math.ceil(remaining / Math.max(1, days / 7)),
    perMonth: Math.ceil(remaining / Math.max(1, days / 30)),
  };
}

const _saveTimers = {};

function storageSetDebounced(key, value, delay = 300) {
  clearTimeout(_saveTimers[key]);
  _saveTimers[key] = setTimeout(() => storageSet(key, value), delay);
}

// ════════════════════════════════════════════════════════════════════════════
// DATE UTILS - all IST-aware
// ════════════════════════════════════════════════════════════════════════════
const TZ = "Asia/Kolkata";
const MONTH_LABELS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

// FIX: the old version did `new Date(new Date().toLocaleString(...))`. That
// round-trips through a locale string whose exact format is not stable across
// ICU versions - ICU 72 switched the AM/PM separator to U+202F, which broke
// `new Date(...)` parsing in several browsers - and it silently discarded
// milliseconds. formatToParts produces the same wall-clock shift with no
// string parsing at all.
const _istFmt = (() => {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: TZ, hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  } catch { return null; }
})();

function nowIST() {
  if (!_istFmt) return new Date();
  const p = {};
  for (const { type, value } of _istFmt.formatToParts(new Date())) p[type] = value;
  return new Date(
    Number(p.year), Number(p.month) - 1, Number(p.day),
    Number(p.hour) % 24, Number(p.minute), Number(p.second), 0
  );
}

// Format a Date's local fields as YYYY-MM-DD.
// FIX: several call sites used `d.toISOString().slice(0,10)` / `.slice(0,7)`,
// which converts to UTC first. For a user in IST (UTC+5:30), local midnight is
// 18:30 the *previous* day in UTC, so day-1 dates silently landed in the
// previous month. Every date key now goes through these helpers.
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function ym(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
}
function getTodayIST() { return ymd(nowIST()); }
function msUntilMidnightIST() {
  const ist = nowIST();
  const next = new Date(ist);
  next.setHours(24, 0, 0, 0);
  return next - ist;
}
function formatDate(d) {
  const dt = new Date(d + "T00:00:00");
  return `${String(dt.getDate()).padStart(2,"0")}-${MONTH_LABELS[dt.getMonth()]}-${String(dt.getFullYear()).slice(-2)}`;
}
// Positive = b is after a
function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}
function daysFromToday(dateStr) {
  const ist = nowIST(); ist.setHours(0,0,0,0);
  return Math.round((new Date(dateStr + "T00:00:00") - ist) / 86400000);
}
// ── Streak, worked out from your data ─────────────────────────────────────
// Each finished day is Spent (has an expense), No-spend (marked, no expense),
// Shielded (empty, covered by a banked shield) or Missed. Today stays "open"
// until midnight, so it never breaks the streak. Shields: one for every 7
// days logged in a row, at most 2 banked, used automatically on a finished
// empty day; logging that day later frees the shield again (it's recomputed).
const SHIELD_EVERY = 7, SHIELD_MAX = 2;
const isDateStr = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
function addDaysStr(d, k) { const x = new Date(d + "T00:00:00"); x.setDate(x.getDate() + k); return ymd(x); }
function computeStreak(expDates, nsDates, today) {
  const status = {};
  const logged = d => expDates.has(d) || nsDates.has(d);
  const all = [...expDates, ...nsDates].filter(d => isDateStr(d) && d <= today).sort();
  if (!all.length) return { count:0, longest:0, shields:0, toNextShield:SHIELD_EVERY, status:{ [today]:"open" }, todayLogged:false };
  let d = all[0];
  const floor = addDaysStr(today, -400);
  if (d < floor) d = floor;
  let run = 0, longest = 0, shields = 0, earn = 0;
  const logDayIn = day => { status[day] = expDates.has(day) ? "spent" : "nospend"; run++; earn++; if (earn >= SHIELD_EVERY) { earn = 0; shields = Math.min(SHIELD_MAX, shields + 1); } };
  for (; d < today; d = addDaysStr(d, 1)) {
    if (logged(d)) logDayIn(d);
    else if (run > 0 && shields > 0) { shields--; status[d] = "shielded"; run++; }
    else { status[d] = "missed"; run = 0; earn = 0; }
    longest = Math.max(longest, run);
  }
  const todayLogged = logged(today);
  if (todayLogged) { logDayIn(today); longest = Math.max(longest, run); } else status[today] = "open";
  return { count:run, longest, shields, toNextShield: shields >= SHIELD_MAX ? null : SHIELD_EVERY - earn, status, todayLogged };
}

function getLastNDays(n) {
  const ist = nowIST();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(ist);
    d.setDate(d.getDate() - (n - 1 - i));
    return ymd(d);
  });
}
function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
// Move a YYYY-MM-DD date forward (dir = 1) or back (dir = -1) by one period.
// `anchorDay` is the bill's original day of month, so a bill due on the 31st
// lands on the 28th/29th/30th in shorter months and returns to the 31st -
// plain setMonth() overflowed instead (Jan 31 + 1 month = Mar 3) and the due
// date then drifted forever.
function stepDate(dateStr, freq, anchorDay, dir = 1) {
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d.getTime())) return dateStr;
  if (freq === "Weekly") { d.setDate(d.getDate() + 7 * dir); return ymd(d); }
  const months = freq === "Yearly" ? 12 * dir : dir;
  const t = new Date(d.getFullYear(), d.getMonth() + months, 1);
  t.setDate(Math.min(anchorDay || d.getDate(), daysInMonth(t.getFullYear(), t.getMonth())));
  return ymd(t);
}
// First due date on or after today. A bill due today stays on today - the old
// loop used <= and pushed it a whole cycle ahead, so no reminder ever showed.
function getNextDueDate(startDate, freq) {
  const start = new Date(startDate + "T00:00:00");
  if (isNaN(start.getTime()) || !RECUR_FREQ_SAFE.includes(freq)) return startDate;
  const todayStr = getTodayIST();
  const anchorDay = start.getDate();
  let cur = startDate, guard = 0;
  while (cur < todayStr && guard++ < 2000) cur = stepDate(cur, freq, anchorDay);
  return cur;
}
// The bill's day-of-month anchor, taken from its original due date.
function recurAnchorDay(r) {
  const d = new Date((r.dueDate || r.nextDue) + "T00:00:00");
  return isNaN(d.getTime()) ? undefined : d.getDate();
}
// A bill's `nextDue` only moves forward when it's paid. This says whether the
// cycle before it was settled, which drives the "Paid" badge and guards
// against paying the same cycle twice.
function recurPaidThisCycle(r) {
  if (!r.nextDue) return false;
  const prevDue = stepDate(r.nextDue, r.frequency, recurAnchorDay(r), -1);
  if (r.lastPaidFor) return r.lastPaidFor >= prevDue;
  return (r.paid || []).some(d => d >= prevDue);   // records from before lastPaidFor existed
}
function isInCurrentMonth(dateStr) {
  const ist = nowIST();
  const d = new Date(dateStr + "T00:00:00");
  return d.getFullYear() === ist.getFullYear() && d.getMonth() === ist.getMonth();
}

// ════════════════════════════════════════════════════════════════════════════
// STREAK - fixed: past-date logging no longer resets streak
// ════════════════════════════════════════════════════════════════════════════
const EMPTY_STREAK = { count: 0, lastDate: null, loggedDates: [], longestStreak: 0 };

function updateStreak(prev, dateStr) {
  const prevDates = Array.isArray(prev.loggedDates) ? prev.loggedDates : [];
  if (prevDates.includes(dateStr)) return prev;              // idempotent
  // FIX: the old cap was `[...loggedDates, dateStr].slice(-90)`, which trims by
  // *insertion* order. Backfilling an old date appended it to the end, so the
  // cap could drop the most recent days instead of the oldest ones.
  const loggedDates = [...new Set([...prevDates, dateStr])].sort().slice(-90);

  if (!prev.lastDate) {
    return { count: 1, lastDate: dateStr, loggedDates, longestStreak: 1 };
  }

  const diff = daysBetween(prev.lastDate, dateStr);

  if (diff < 0) {
    // Past date - record it but DON'T move lastDate forward.
    // FIX: backfilling a missed day used to leave `count` untouched, so
    // repairing a gap did nothing. Recompute the unbroken run ending at
    // lastDate instead.
    const set = new Set(loggedDates);
    const cursor = new Date(prev.lastDate + "T00:00:00");
    let run = 0;
    while (run < 90 && set.has(ymd(cursor))) { run++; cursor.setDate(cursor.getDate() - 1); }
    const count = Math.max(prev.count || 0, run);
    return { ...prev, loggedDates, count, longestStreak: Math.max(prev.longestStreak || 0, count) };
  }
  if (diff === 0) return prev;  // Same day - idempotent (already handled above)

  const count = diff === 1 ? prev.count + 1 : 1;
  const longestStreak = Math.max(prev.longestStreak || 0, count);
  return { count, lastDate: dateStr, loggedDates, longestStreak };
}

// ════════════════════════════════════════════════════════════════════════════
// FINANCE UTILS
// ════════════════════════════════════════════════════════════════════════════
const MAX_AMOUNT = 10000000;
const MAX_TENURE = 600;

function isValidAmount(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT;
}
function calcEMI(principal, annualRate, tenureMonths) {
  // FIX: tenure 0 divided by zero and non-numeric input produced NaN/Infinity,
  // which then poisoned every total that touched it.
  const p = Number(principal), rate = Number(annualRate), t = Math.floor(Number(tenureMonths));
  if (!Number.isFinite(p) || !Number.isFinite(rate) || !Number.isFinite(t) || t <= 0 || p <= 0) return 0;
  if (rate === 0) return p / t;
  const r = rate / 12 / 100;
  const pow = Math.pow(1 + r, t);
  if (!Number.isFinite(pow) || pow === 1) return p / t;
  return (p * r * pow) / (pow - 1);
}
function buildAmortization(principal, annualRate, tenureMonths) {
  const t = Math.max(0, Math.min(Math.floor(Number(tenureMonths)) || 0, MAX_TENURE));
  if (t === 0 || !(Number(principal) > 0)) return [];
  const emi = calcEMI(principal, annualRate, t);
  let balance = principal;
  return Array.from({ length: t }, (_, i) => {
    const interest = annualRate === 0 ? 0 : balance * (annualRate / 12 / 100);
    const principalPart = emi - interest;
    balance = Math.max(0, balance - principalPart);
    return {
      month: i + 1,
      emi: Math.round(emi),
      interest: Math.round(interest),
      principal: Math.round(principalPart),
      balance: Math.round(balance),
    };
  });
}
// Principal still owed after the instalments paid so far.
function emiOutstanding(loan) {
  const paid = Math.min((loan.paidMonths || []).length, Number(loan.tenure) || 0);
  if (paid === 0) return Number(loan.principal) || 0;
  const sched = buildAmortization(loan.principal, loan.rate, loan.tenure);
  return sched[paid - 1] ? sched[paid - 1].balance : 0;
}
// Effect of a lump-sum prepayment, both ways banks offer it: keep the EMI and
// finish sooner, or keep the tenure and pay a lower EMI. Interest figures are
// approximate (the last instalment is usually smaller than a full EMI).
function prepaymentImpact(loan, amount) {
  const outstanding = emiOutstanding(loan);
  const remaining = Math.max(0, (Number(loan.tenure) || 0) - (loan.paidMonths || []).length);
  const emi = Number(loan.emi) || 0;
  const pre = Math.max(0, Math.min(Number(amount) || 0, outstanding));
  const newBal = outstanding - pre;
  const r = (Number(loan.rate) || 0) / 12 / 100;
  let newMonths;
  if (newBal <= 0 || emi <= 0) newMonths = 0;
  else if (r === 0) newMonths = Math.ceil(newBal / emi);
  else {
    const x = 1 - (r * newBal) / emi;
    newMonths = x <= 0 ? remaining : Math.ceil(-Math.log(x) / Math.log(1 + r));
  }
  newMonths = Math.min(newMonths, remaining);
  const oldInterest = Math.max(0, emi * remaining - outstanding);
  const newInterest = Math.max(0, emi * newMonths - newBal);
  return {
    outstanding: Math.round(outstanding), prepay: Math.round(pre), remaining, newMonths,
    monthsSaved: Math.max(0, remaining - newMonths),
    interestSaved: Math.max(0, Math.round(oldInterest - newInterest)),
    newEmi: remaining > 0 && newBal > 0 ? Math.round(calcEMI(newBal, loan.rate, remaining)) : 0,
  };
}

function toMonthlyAmount(amount, frequency) {
  const n = Number(amount) || 0;
  // FIX: a month is 52/12 weeks, not 4. The old `* 4` under-counted every
  // weekly recurring bill by 7.7% in all projections.
  if (frequency === "Weekly") return Math.round(n * 52 / 12);
  if (frequency === "Yearly") return Math.round(n / 12);
  return n;
}

// FIX: budget now uses only current-month spending, excluding gift/transfer categories
function computeMonthlyTotal(expenses, excludedCategories = []) {
  return expenses
    .filter(e => isInCurrentMonth(e.date) && !excludedCategories.includes(e.category))
    .reduce((s, e) => s + e.amount, 0);
}

// ── STREAK RANK ─────────────────────────────────────────────────────────────
// The per-scene rank ladders (space / marina / F1 / volcano / DBZ) went away
// ── EMI DUE DATE REMINDERS ────────────────────────────────────────────────
// Which month's instalment is next: the first unpaid month counting from the
// first month ever paid, so a missed month stays visible (and is paid first)
// instead of disappearing the moment the current month is paid. With no
// payments yet it's the current month - a loan tracked from midway doesn't
// suddenly show years of "missed" instalments.
function getEmiDueMonth(loan, today) {
  const base = today ? new Date(today + "T00:00:00") : nowIST();
  const cur = new Date(base.getFullYear(), base.getMonth(), 1);
  const paid = new Set(loan.paidMonths || []);
  const sortedPaid = [...paid].sort();
  let d = new Date(cur);
  if (sortedPaid.length) {
    const [y, m] = sortedPaid[0].split("-").map(Number);
    const first = new Date(y, m - 1, 1);
    if (first < cur) d = first;
  }
  let guard = 0;
  while (paid.has(ym(d)) && guard++ < 1200) d.setMonth(d.getMonth() + 1);
  return ym(d);
}
function getEmiNextDueDate(loan, today) {
  const [y, m] = getEmiDueMonth(loan, today).split("-").map(Number);
  const dd = Math.max(1, Math.min(28, Number(loan.dueDay) || 5));
  return ymd(new Date(y, m - 1, dd));
}
function getEmiReminders(emis, today, dismissedMap) {
  return emis
    .map(loan => {
      const remaining = Number(loan.tenure) - (loan.paidMonths || []).length;
      if (!(remaining > 0)) return null;                       // fully paid off
      const dueDateStr_raw = getEmiNextDueDate(loan, today);
      const days = daysFromToday(dueDateStr_raw);
      if (days > 3) return null;                               // not due soon
      if (dismissedMap && dismissedMap[`emi-${loan.id}`] === today) return null;
      return {
        id: `emi-${loan.id}`,
        name: `${loan.name} EMI`,
        amount: loan.emi,
        daysUntil: days,
        dueDateStr: formatDate(dueDateStr_raw),
        category: "Bills",
        isEmi: true,
        loanId: loan.id,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.daysUntil - b.daysUntil);
}

// ── CREDIT CARDS ──────────────────────────────────────────────────────────
// A card is a liability, not an account. Spending on it raises `outstanding`
// (the expense counts toward budgets the day it is swiped); paying the bill
// moves money from a bank/cash into the card. A bill payment is deliberately
// NOT an expense - logging it again would double-count every card purchase.
function isCardSource(src) { return typeof src === "string" && src.startsWith("card:"); }
// Indian card convention: 5% of the balance, floor of ₹200 (or the whole
// balance if it's smaller than that).
function cardMinDue(outstanding) {
  const o = Math.max(0, Number(outstanding) || 0);
  if (o <= 200) return Math.round(o);
  return Math.max(200, Math.round(o * 0.05));
}
// Payments are tagged with the bill cycle (the YYYY-MM of the due date they
// were paying towards), not the calendar month they were made in, so paying
// February's bill early in late January still counts for February.
function cardPaidInCycle(card, cycleKey) {
  return (card.payments || []).filter(p => p.cycle === cycleKey).reduce((s, p) => s + (Number(p.amount) || 0), 0);
}
function cardCycleSettled(card, cycleKey) {
  return (Number(card.outstanding) || 0) <= 0 || (card.minMetMonths || []).includes(cycleKey);
}
// Same shape as getEmiNextDueDate: this month's due date until that bill is
// handled (cleared, or at least the minimum paid), then next month's. An
// unpaid past due date stays put so it keeps showing as overdue.
function getCardNextDueDate(card, today) {
  const base = today ? new Date(today + "T00:00:00") : nowIST();
  base.setHours(0, 0, 0, 0);
  const d = new Date(base.getFullYear(), base.getMonth(), Math.max(1, Math.min(28, Number(card.dueDay) || 20)));
  if (cardCycleSettled(card, ym(d))) d.setMonth(d.getMonth() + 1);
  return ymd(d);
}
// Statement view from the card's statement day: spend in the last closed
// cycle (what the bill is made of) and spend since then (unbilled).
function cardStatement(card, expenses, today) {
  const t = new Date(today + "T00:00:00");
  const day = Math.max(1, Math.min(28, Number(card.billDay) || 1));
  const close = new Date(t.getFullYear(), t.getMonth(), day);
  if (close > t) close.setMonth(close.getMonth() - 1);
  const prevClose = new Date(close.getFullYear(), close.getMonth() - 1, day);
  const closeStr = ymd(close), prevStr = ymd(prevClose);
  const src = `card:${card.id}`;
  let billed = 0, unbilled = 0;
  expenses.forEach(e => {
    if (e.paySource !== src) return;
    if (e.date > prevStr && e.date <= closeStr) billed += e.amount;
    else if (e.date > closeStr) unbilled += e.amount;
  });
  return { closeStr, billed, unbilled };
}
function getCardReminders(cards, today, dismissedMap) {
  return asArray(cards)
    .map(card => {
      const out = Number(card.outstanding) || 0;
      if (out <= 0) return null;
      const due = getCardNextDueDate(card, today);
      const days = daysFromToday(due);
      if (days > 3) return null;
      if (dismissedMap && dismissedMap[`cc-${card.id}`] === today) return null;
      return {
        id: `cc-${card.id}`,
        name: `${card.name} bill`,
        amount: out,
        minDue: cardMinDue(out),
        daysUntil: days,
        dueDateStr: formatDate(due),
        category: "Bills",
        isCard: true,
        cardId: card.id,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.daysUntil - b.daysUntil);
}

function groupByDate(expenses) {
  const grouped = {}, dailyTotal = {};
  [...expenses]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .forEach(e => {
      if (!grouped[e.date]) grouped[e.date] = [];
      grouped[e.date].push(e);
      dailyTotal[e.date] = (dailyTotal[e.date] || 0) + e.amount;
    });
  return { grouped, dailyTotal };
}
// FIX: the old bank branch of these helpers wrote `pot.usableBank`, but
// `usableTotal` is computed from the `banks` array - nothing ever reads
// `pot.usableBank`. Bank movement is handled exclusively by deductBank /
// refundBank now, so these are cash-only and the dead field is gone.
function deductPot(pot, source, amount) {
  if (source !== "cash") return pot;
  return { ...pot, usableCash: round2(Math.max(0, (Number(pot.usableCash)||0) - (Number(amount)||0))) };
}
function refundPot(pot, source, amount) {
  if (source !== "cash") return pot;
  return { ...pot, usableCash: round2((Number(pot.usableCash)||0) + (Number(amount)||0)) };
}
// Resolve which bank object is active given paySource and banks list
function resolveBank(paySource, banks) {
  if (!paySource || paySource === "cash" || isCardSource(paySource)) return null;
  const id = paySource.startsWith("bank:") ? paySource.slice(5) : null;
  if (!id) return banks[0] || null;
  return banks.find(b => String(b.id) === id) || banks[0] || null;
}
// Small pill shown next to each expense: Cash / Bank / Card.
function paySourceBadge(paySource, dark) {
  if (paySource === "cash") return { label:"Cash", icon:<CashIcon/>, bg:dark?"#052e16":"#dcfce7", color:dark?"#86efac":"#16a34a" };
  if (isCardSource(paySource)) return { label:"Card", icon:<CardIcon/>, bg:dark?"#2e1065":"#ede9fe", color:dark?"#c4b5fd":"#7c3aed" };
  return { label:"Bank", icon:<BankIcon/>, bg:dark?"#172554":"#dbeafe", color:dark?"#93c5fd":"#2563eb" };
}
// FIX: these used to map over `banks` and, if the id in paySource no longer
// existed (its account had been deleted), silently match nothing - the expense
// was recorded but no balance ever moved, and refunds vanished. They now fall
// back to the default account so money is never lost.
function bankIndexFor(banks, paySource) {
  if (!paySource || paySource === "cash") return -1;
  const id = paySource.startsWith("bank:") ? paySource.slice(5) : null;
  let idx = id ? banks.findIndex(b => String(b.id) === id) : -1;
  if (idx === -1) idx = banks.findIndex(b => b.isDefault);
  if (idx === -1 && banks.length > 0) idx = 0;
  return idx;
}
function applyToBank(banks, paySource, delta, clampAtZero) {
  const idx = bankIndexFor(banks, paySource);
  if (idx === -1) return banks;
  return banks.map((b, i) => {
    if (i !== idx) return b;
    const next = round2((Number(b.balance)||0) + delta);
    return { ...b, balance: clampAtZero ? Math.max(0, next) : next };
  });
}
function deductBank(banks, paySource, amount) {
  return applyToBank(banks, paySource, -(Number(amount)||0), true);
}
function refundBank(banks, paySource, amount) {
  return applyToBank(banks, paySource, (Number(amount)||0), false);
}
function buildTrendData(expenses) {
  const now = nowIST();
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    const yr = d.getFullYear(), mo = d.getMonth();
    const total = expenses
      .filter(e => { const ed = new Date(e.date + "T00:00:00"); return ed.getFullYear() === yr && ed.getMonth() === mo; })
      .reduce((s, e) => s + e.amount, 0);
    return { label: MONTH_LABELS[mo], total, isCurrent: i === 5 };
  });
}

// ════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ════════════════════════════════════════════════════════════════════════════
// The 20-hue accent palette and the scene picker were removed along with the
// canvas streak game. The accent is now derived from the retro / normal theme
// toggle alone - "Sky" was the app's default hue, so it stays as the classic
// accent.
const ACCENT_CLASSIC = { light: "#0369a1", dark: "#38bdf8" };
// Travel mode currencies - foreign currency support is scoped to Travel mode
// only. Every other part of the app (budgets, streaks, charts, splits, EMI)
// keeps working in INR because trip expenses are still stored with an INR
// `amount`, converted at the rate the user sets for the trip; the original
// foreign amount + currency are kept alongside just for display.
const CURRENCIES = [
  { code:"INR", symbol:"₹",  name:"Indian Rupee (local — no conversion)" },
  { code:"USD", symbol:"$",  name:"US Dollar" },
  { code:"EUR", symbol:"€",  name:"Euro" },
  { code:"GBP", symbol:"£",  name:"British Pound" },
  { code:"AED", symbol:"AED", name:"UAE Dirham" },
  { code:"SGD", symbol:"S$", name:"Singapore Dollar" },
  { code:"THB", symbol:"฿",  name:"Thai Baht" },
  { code:"JPY", symbol:"¥",  name:"Japanese Yen" },
  { code:"AUD", symbol:"A$", name:"Australian Dollar" },
  { code:"MYR", symbol:"RM", name:"Malaysian Ringgit" },
  { code:"LKR", symbol:"Rs", name:"Sri Lankan Rupee" },
  { code:"NPR", symbol:"Rs", name:"Nepalese Rupee" },
  { code:"CHF", symbol:"CHF", name:"Swiss Franc" },
];
function getCurrency(code) { return CURRENCIES.find(c => c.code === code) || CURRENCIES[0]; }

// ── LIVE EXCHANGE RATES ──────────────────────────────────────────────────────
// Frankfurter (api.frankfurter.app) mirrors the European Central Bank's daily
// reference rates: free, no API key, CORS-enabled for direct browser fetches,
// and it supports historical lookups back to 1999 - exactly what "fetch the
// rate for the date of entry" needs. It only carries ECB-tracked currencies
// though, so 3 of our 12 (AED, LKR, NPR) have no live source and always fall
// back to manual entry.
const FRANKFURTER_SUPPORTED = new Set([
  "USD","EUR","GBP","SGD","THB","JPY","AUD","MYR","CHF",
]);
// The ECB only publishes on business days; requesting a weekend/holiday date
// from the historical endpoint still resolves (Frankfurter returns the most
// recent prior rate), so no special-casing is needed there. A date in the
// future has no rate yet, so those route to /latest instead.
async function fetchLiveFxRate(currency, dateStr, todayStr) {
  // FIX: api.frankfurter.app stopped being a reliable host for this — the
  // project's maintained domain is now api.frankfurter.dev (v1 endpoints,
  // same query shape but base=/symbols= instead of from=/to=). Also added a
  // hard timeout: a hung request used to leave fxStatus stuck on "loading"
  // forever with no error surfaced.
  const endpoint = dateStr && dateStr > todayStr ? "latest" : (dateStr || "latest");
  const url = `https://api.frankfurter.dev/v1/${endpoint}?base=${encodeURIComponent(currency)}&symbols=INR`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  let res;
  try {
    res = await fetch(url, { signal: controller.signal });
  } catch (e) {
    throw new Error(e.name === "AbortError" ? "fx: request timed out" : `fx: network error (${e.message})`);
  } finally {
    clearTimeout(timeout);
  }
  if (!res.ok) throw new Error(`fx http ${res.status}`);
  const data = await res.json();
  const rate = data && data.rates && Number(data.rates.INR);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("fx: no INR rate in response");
  return rate;
}
// Optional full theme (background + surfaces + accent) — matches the reference
// icon: white/cream base, bold
// retro-ink outlines, teal chrome bars, orange as the primary accent, yellow
// as a secondary highlight.
const RETRO_THEME = {
  bg:          "#f4f1e6",
  cardBg:      "#ffffff",
  border:      "#0e1c54",
  textMain:    "#0e1c54",
  textMute:    "#5b6690",
  inputBg:     "#ffffff",
  inputBorder: "#0e1c54",
  subbg:       "#eef0fa",
  teal:        "#5cc9c6",
  orange:      "#f2a25e",
  yellow:      "#f6da6e",
};
// Dark counterpart of RETRO_THEME - icy-grey base (not navy) with a red/green
// accent pair. Button text in retro mode is always painted in this theme's
// `border` color (near-white — see btnPrimary at ~L2132/L3541), so `orange`
// (the primary accent, used for button backgrounds/active states/toggles)
// has to stay dark/saturated enough for that near-white text to stay
// legible — a bright neon green failed this (~2:1 contrast); the deep green
// below checks out around 4.9:1. `teal` carries the red accent, `yellow`
// keeps the road-line yellow. Every place that reads RETRO_THEME.<key> now
// reads (dark?RETRO_THEME_DARK:RETRO_THEME).<key> instead, so "Retro theme"
// and "Dark mode" can be combined.
const RETRO_THEME_DARK = {
  // "Arcade": near-black, cream outlines. The primary accent (`orange`) is
  // replaced at runtime by your net worth tier colour — see `accent` in App.
  bg:          "#111111",
  cardBg:      "#1B1B1B",
  border:      "#F7F3E8",
  textMain:    "#F7F3E8",
  textMute:    "#A3A09A",
  inputBg:     "#1B1B1B",
  inputBorder: "#F7F3E8",
  subbg:       "#262626",
  teal:        "#38D6CF",
  orange:      "#D4D7DD",
  yellow:      "#FFE066",
};
const CAT_PALETTE = [
  { bg:"#fee2e2",text:"#dc2626",darkBg:"#450a0a",darkText:"#fca5a5" },
  { bg:"#dcfce7",text:"#16a34a",darkBg:"#052e16",darkText:"#86efac" },
  { bg:"#dbeafe",text:"#2563eb",darkBg:"#172554",darkText:"#93c5fd" },
  { bg:"#ede9fe",text:"#7c3aed",darkBg:"#2e1065",darkText:"#c4b5fd" },
  { bg:"#fef9c3",text:"#ca8a04",darkBg:"#422006",darkText:"#fde047" },
  { bg:"#fce7f3",text:"#db2777",darkBg:"#500724",darkText:"#f9a8d4" },
  { bg:"#ffedd5",text:"#ea580c",darkBg:"#431407",darkText:"#fdba74" },
  { bg:"#cffafe",text:"#0891b2",darkBg:"#083344",darkText:"#67e8f9" },
  { bg:"#d1fae5",text:"#059669",darkBg:"#022c22",darkText:"#6ee7b7" },
  { bg:"#fdf2f8",text:"#a21caf",darkBg:"#4a044e",darkText:"#f0abfc" },
  { bg:"#fff7ed",text:"#c2410c",darkBg:"#431407",darkText:"#fb923c" },
  { bg:"#f0fdf4",text:"#15803d",darkBg:"#052e16",darkText:"#4ade80" },
];
// Category colours used only when the Retro theme is active — light tints in
// the teal/orange/yellow/retro family so chips stay on-palette on the white cards.
const RETRO_CAT_PALETTE = [
  { bg:"#e0f5f3", text:"#0f7a72" },
  { bg:"#fdebd8", text:"#c2680f" },
  { bg:"#fdf3d0", text:"#9c7a12" },
  { bg:"#e5e9f7", text:"#1c2f6e" },
  { bg:"#daf3ef", text:"#127a6e" },
  { bg:"#ffe4cf", text:"#c2450f" },
  { bg:"#fff2c4", text:"#8a6b1f" },
  { bg:"#dff0f7", text:"#0e7490" },
  { bg:"#e1f7ea", text:"#0f7a4a" },
  { bg:"#ffe3da", text:"#c2451f" },
  { bg:"#e8eaf8", text:"#33418a" },
  { bg:"#f7f0dc", text:"#8a6b1f" },
];
// Merchant keywords used to guess a category (receipt OCR, statement import).
const CATEGORY_HINTS = [
  { cat:"Food",          words:["food","restaurant","cafe","swiggy","zomato","hotel","dhaba","mess","biryani","pizza","burger","dominos","mcdonald","kfc","starbucks","chaayos","eatsure"] },
  { cat:"Groceries",     words:["grocery","supermarket","mart","bigbasket","blinkit","zepto","instamart","dmart","kirana","vegetables","fruits","jiomart","more retail"] },
  { cat:"Travel",        words:["travel","uber","ola","rapido","auto","bus","train","metro","flight","fuel","petrol","diesel","irctc","redbus","makemytrip","indigo","fastag","hpcl","bpcl","iocl","indian oil"] },
  { cat:"Shopping",      words:["shopping","amazon","flipkart","myntra","ajio","meesho","nykaa","cloth","shoes","mall","decathlon"] },
  { cat:"Bills",         words:["bill","electricity","water","gas","internet","broadband","mobile","recharge","insurance","airtel","jio","bescom","tneb","msedcl","act fibernet"] },
  { cat:"Entertainment", words:["entertainment","movie","pvr","inox","netflix","spotify","hotstar","bookmyshow","gaming","youtube premium","prime video"] },
];
// Categories are kept in alphabetical order everywhere (dropdowns, Manage
// Categories, filters). "Others" is the catch-all, so it stays at the end.
function sortCategories(list) {
  return [...list].sort((a, b) =>
    a.name === "Others" ? 1 : b.name === "Others" ? -1 : a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}
const DEFAULT_CATEGORIES = [
  {name:"Food",colorIdx:0},{name:"Groceries",colorIdx:1},{name:"Travel",colorIdx:2},
  {name:"Shopping",colorIdx:3},{name:"Bills",colorIdx:4},{name:"Entertainment",colorIdx:5},
  {name:"Others",colorIdx:6},
];
const DEFAULT_POT = {
  usableCash:0,usableBank:0,savings:0,investments:0,gold:0,

  incomes:[{id:1,label:"Salary",amount:0,frequency:"Monthly",active:true}],
  extras:[],
};
const RECUR_FREQ = ["Monthly","Weekly","Yearly"];
const AVATAR_COLORS = ["#4f46e5","#7c3aed","#db2777","#059669","#d97706","#dc2626","#0891b2"];
const RETRO_AVATAR_COLORS = ["#f2a25e","#5cc9c6","#f6da6e","#7ec9e8","#f28b6b","#8fd9c4","#e0c088"];
const AVATAR_OPTIONS = [{ id:"initials", label:"Initials", emoji:null }];

function avatarColor(name, retro) {
  const palette = retro ? RETRO_AVATAR_COLORS : AVATAR_COLORS;
  if (!name) return palette[0];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % palette.length;
  return palette[h];
}
function getInitials(name) {
  if (!name) return "?";
  return name.trim().split(" ").slice(0,2).map(w => w[0].toUpperCase()).join("");
}
function getDayPart() {
  const h = nowIST().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
function getGreeting(name) {
  const h = nowIST().getHours();
  const part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  return name ? `${part}, ${name.split(" ")[0]}!` : `${part}!`;
}
function haptic(pattern = 10) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); }
  catch { /* vibration unsupported or blocked by the platform - not fatal */ }
}

// ════════════════════════════════════════════════════════════════════════════
// BIOMETRIC HELPERS
// ════════════════════════════════════════════════════════════════════════════
function bufToB64(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))); }
function b64ToBuf(b64) {
  const bin = atob(b64); const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}
function saveBioCred(id) { storageSet(KEYS.BIO_CRED, bufToB64(id)); }
function loadBioCred() {
  const s = storageGet(KEYS.BIO_CRED, null);
  return s ? b64ToBuf(s) : null;
}
// ════════════════════════════════════════════════════════════════════════════
// PIN HASHING + LOCKOUT
// ════════════════════════════════════════════════════════════════════════════
// FIX: the PIN used to be stored as plain text ("1234") in localStorage, and
// there was no limit on attempts - a 4-digit code with unlimited guesses at
// ~120ms each is trivially scriptable. It is now stored as a salted SHA-256
// digest, and failed attempts trigger an escalating lockout.
// (This still cannot protect data from someone with devtools access, since
// localStorage is readable regardless. It raises the bar for a shared or lost
// device, which is the realistic threat here.)
const PIN_LOCK_KEY = "myspendr_pin_lock_v1";
const PIN_MAX_ATTEMPTS = 5;

async function hashPin(pin, salt) {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bufToB64(digest);
}
async function setPin(pin) {
  const salt = bufToB64(crypto.getRandomValues(new Uint8Array(16)));
  storageSet(KEYS.PIN, { v: 2, salt, hash: await hashPin(pin, salt), len: pin.length });
  storageRemove(PIN_LOCK_KEY);
  storageRemove(KEYS.PIN_SKIP);
}
async function verifyPin(pin) {
  const stored = storageGet(KEYS.PIN, null);
  if (!stored) return false;
  // Legacy plain-text PIN from an older build - accept once, then upgrade.
  if (typeof stored === "string") {
    if (stored !== pin) return false;
    await setPin(pin);
    return true;
  }
  if (!stored.salt || !stored.hash) return false;
  const candidate = await hashPin(pin, stored.salt);
  // Constant-time-ish compare; both strings are the same length by construction.
  if (candidate.length !== stored.hash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) diff |= candidate.charCodeAt(i) ^ stored.hash.charCodeAt(i);
  return diff === 0;
}
function hasStoredPin() {
  const s = storageGet(KEYS.PIN, null);
  if (!s) return false;
  return typeof s === "string" ? s.length === 4 : !!(s.salt && s.hash);
}
function getPinLength() {
  const s = storageGet(KEYS.PIN, null);
  return s && typeof s === "object" && s.len === 6 ? 6 : 4;
}
function getPinLock() {
  const l = storageGet(PIN_LOCK_KEY, { fails: 0, until: 0 });
  return { fails: Number(l.fails) || 0, until: Number(l.until) || 0 };
}
function recordPinFailure() {
  const { fails } = getPinLock();
  const next = fails + 1;
  // 5 free attempts, then 30s, 1m, 2m, 4m... capped at 15 minutes.
  const over = next - PIN_MAX_ATTEMPTS;
  const until = over > 0
    ? Date.now() + Math.min(15 * 60 * 1000, 30 * 1000 * Math.pow(2, over - 1))
    : 0;
  storageSet(PIN_LOCK_KEY, { fails: next, until });
  return { fails: next, until };
}
function clearPinLock() { storageRemove(PIN_LOCK_KEY); }

async function isBiometricAvailable() {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  try { return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
  catch { return false; }
}
async function registerBiometric() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "mySpendr", id: window.location.hostname || "localhost" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "myspendr-user", displayName: "mySpendr User" },
      pubKeyCredParams: [{ type:"public-key",alg:-7 },{ type:"public-key",alg:-257 }],
      authenticatorSelection: { authenticatorAttachment:"platform",userVerification:"required",residentKey:"preferred" },
      timeout: 60000,
    },
  });
  // FIX: navigator.credentials.create can resolve with null; reading
  // cred.rawId then threw a TypeError instead of surfacing a clean failure.
  if (!cred || !cred.rawId) throw new Error("no-cred");
  saveBioCred(cred.rawId);
  return true;
}
async function verifyBiometric() {
  const credId = loadBioCred();
  if (!credId) throw new Error("no-cred");
  await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: window.location.hostname || "localhost",
      allowCredentials: [{ type:"public-key", id: credId }],
      userVerification: "required",
      timeout: 60000,
    },
  });
  return true;
}

// ════════════════════════════════════════════════════════════════════════════
// NOTIFICATION HELPERS
// ════════════════════════════════════════════════════════════════════════════
async function requestNotifPermission() {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  return (await Notification.requestPermission()) === "granted";
}
// ════════════════════════════════════════════════════════════════════════════
// ICONS
// ════════════════════════════════════════════════════════════════════════════
// FIX (mobile icon fit): every icon now renders with display:"block" (kills the
// few px of inline/baseline whitespace that made icons sit off-center inside
// buttons and rows) and flexShrink:0 (stops icons from getting squashed
// narrower-than-tall when a flex row runs out of horizontal space on small
// screens). Both merge with any style passed in via props so call sites can
// still override/extend if needed.
const ICON_SAFE_STYLE = { display:"block", flexShrink:0 };
const SunIcon    = ({ style }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>;
const MoonIcon   = ({ style }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>;
const EyeIcon    = ({ style }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>;
const EyeOffIcon = ({ style }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.62 21.62 0 0 1 5.06-6.06M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.6 21.6 0 0 1-2.94 4.24M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>;
const EditIcon   = ({ style }) => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>;
const TrashIcon  = ({ style }) => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>;
const RepeatIcon = ({ style }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>;
const PlusIcon   = ({ style }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>;
const CheckIcon  = ({ style }) => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><polyline points="20 6 9 17 4 12"/></svg>;
const TrendIcon  = ({ style }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>;
const PiggyIcon  = ({ style }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M19 8a7 7 0 0 0-14 0c0 2.5 1.3 4.7 3.3 6L8 20h8l-.3-6A7 7 0 0 0 19 8z"/><line x1="12" y1="2" x2="12" y2="4"/><line x1="8" y1="20" x2="16" y2="20"/></svg>;
const ZapIcon    = ({ style }) => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>;
const BankIcon   = ({ style }) => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><line x1="3" y1="22" x2="21" y2="22"/><line x1="6" y1="18" x2="6" y2="11"/><line x1="10" y1="18" x2="10" y2="11"/><line x1="14" y1="18" x2="14" y2="11"/><line x1="18" y1="18" x2="18" y2="11"/><polygon points="12 2 20 7 4 7"/></svg>;
const CashIcon   = ({ style }) => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>;
const CardIcon   = ({ style }) => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/><line x1="5" y1="15" x2="10" y2="15"/></svg>;
const ChevronL   = ({ style }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><polyline points="15 18 9 12 15 6"/></svg>;
const GridIcon   = ({ style }) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>;
const BellIcon   = ({ size=15, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>;
const XIcon      = ({ size=14, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const HomeIcon   = ({ size=22, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>;
const ListIcon   = ({ size=22, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>;
const WalletIcon = ({ size=22, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4"/><path d="M4 6v12c0 1.1.9 2 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h2v-4z"/></svg>;
const EmiIcon    = ({ size=22, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/><line x1="7" y1="15" x2="7" y2="15"/><line x1="12" y1="15" x2="12" y2="15"/></svg>;
const MicIcon    = ({ size=22, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>;
const CameraIcon = ({ size=22, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>;
const UsersIcon  = ({ size=22, style }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
const ChevDown   = ({ color, style }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ ...ICON_SAFE_STYLE, ...style }}><polyline points="6 9 12 15 18 9"/></svg>;

// ════════════════════════════════════════════════════════════════════════════
// ERROR BOUNDARY
// ════════════════════════════════════════════════════════════════════════════
// The biometric credential is tied to this device's authenticator, so it is
// useless (and only confusing) inside a backup restored elsewhere.
const BACKUP_EXCLUDE = new Set([KEYS.BIO_CRED]);
function downloadBackup() {
  const data = {};
  Object.values(KEYS).forEach(k => {
    if (BACKUP_EXCLUDE.has(k)) return;
    const raw = localStorage.getItem(k);
    if (raw !== null) data[k] = raw;
  });
  const payload = { app:"mySpendr", version:3, exportedAt:new Date().toISOString(), data };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type:"application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `myspendr-backup-${getTodayIST()}.json`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  storageSet(KEYS.BACKUP_META, { ...asObject(storageGet(KEYS.BACKUP_META, {})), lastBackup: Date.now() });
}

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error("[ErrorBoundary]", error, info); }
  // "Try again" alone just re-rendered the same bad data. Offer a way out:
  // save everything first, then wipe this device's copy if it keeps failing.
  resetData() {
    if (!window.confirm("Delete all mySpendr data on this device? Download a backup first if you haven't.")) return;
    try {
      Object.values(KEYS).forEach(k => localStorage.removeItem(k));
      localStorage.removeItem(PIN_LOCK_KEY);
    } catch { /* storage unavailable */ }
    window.location.reload();
  }
  render() {
    if (this.state.error) {
      const { dark } = this.props;
      const btn = { border:"none", borderRadius:12, padding:"10px 18px", fontSize:14, fontWeight:600, cursor:"pointer" };
      return (
        <div style={{ minHeight: "100vh", background: dark ? tn("#030712") : "#f8fafc", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 32, fontFamily: "'DM Sans', sans-serif" }}>
          <div style={{ marginBottom: 16 }}><IconTile d={ICON_PATHS.alert} size={56}/></div>
          <h2 style={{ margin: "0 0 8px", color: dark ? "#f9fafb" : tn("#111827"), fontSize: 20, fontWeight: 700 }}>Something went wrong</h2>
          <p style={{ margin: "0 0 24px", color: "#6b7280", fontSize: 14, textAlign: "center", maxWidth: 320 }}>
            {this.state.error.message || "An unexpected error occurred."}
          </p>
          <div style={{ display:"flex", flexDirection:"column", gap:8, width:"100%", maxWidth:260 }}>
            <button onClick={() => this.setState({ error: null })} style={{ ...btn, background:"#4f46e5", color:"#fff" }}>Try again</button>
            <button onClick={() => { try { downloadBackup(); } catch { /* nothing to save */ } }} style={{ ...btn, background:dark?tn("#1f2937"):"#e5e7eb", color:dark?"#f9fafb":tn("#111827") }}>Download backup</button>
            <button onClick={() => this.resetData()} style={{ ...btn, background:"none", color:"#ef4444", border:"1px solid #ef4444" }}>Reset app data</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ════════════════════════════════════════════════════════════════════════════
// SHARED UI COMPONENTS
// ════════════════════════════════════════════════════════════════════════════
function Toast({ msg }) {
  if (!msg) return null;
  return (
    <div style={{ position:"fixed",top:"env(safe-area-inset-top,16px)",left:"50%",transform:"translateX(-50%)",zIndex:999,background:"var(--accent)",color:"var(--on-accent, #fff)",padding:"10px 20px",borderRadius:12,fontSize:13,fontWeight:500,boxShadow:"0 4px 20px rgba(0,0,0,0.2)",whiteSpace:"nowrap",pointerEvents:"none" }}>
      {msg}
    </div>
  );
}

function MoneyBag({ fillPercent, amount = 0, size = "md" }) {
  const clamp = Math.max(0, Math.min(100, fillPercent));
  const barColor = clamp <= 20 ? "#ef4444" : clamp <= 40 ? "#f97316" : clamp <= 60 ? "#f59e0b" : "#fbbf24";
  const barW = size === "sm" ? 60 : size === "lg" ? 100 : 80;
  // Rupee-symbol tier by total money: 1x under ₹1L, 2x ₹1L–5L, 3x ₹5L+
  const absAmount = Math.abs(Number(amount) || 0);
  const tier = absAmount >= 500000 ? 3 : absAmount >= 100000 ? 2 : 1;
  const baseFontSize = size === "sm" ? 52 : size === "lg" ? 96 : 72;
  // Scale down as symbols stack up so 2-3 ₹s don't overflow the card.
  const fontSize = baseFontSize * (tier === 3 ? 0.62 : tier === 2 ? 0.78 : 1);
  return (
    <div style={{ display:"flex",flexDirection:"column",alignItems:"center",gap:6 }}>
      <style>{`@keyframes _bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}@keyframes _pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}.mbob{animation:_bob 2s ease-in-out infinite}.mpulse{animation:_pulse 2s ease-in-out infinite}`}</style>
      <div className="mbob" title={`₹${absAmount.toLocaleString("en-IN")}`}
        style={{ fontSize, lineHeight:1, userSelect:"none", fontWeight:800, fontFamily:"'DM Mono',monospace", color:barColor, display:"flex", gap:tier>1?"0.04em":0 }}>
        {Array.from({ length: tier }, (_, i) => <span key={i}>₹</span>)}
      </div>
      <div style={{ width:barW,height:5,borderRadius:99,background:"rgba(0,0,0,0.08)",overflow:"hidden" }}>
        <div style={{ height:5,borderRadius:99,width:`${clamp}%`,background:barColor,transition:"width 0.6s ease" }} />
      </div>
    </div>
  );
}

function SourcePill({ value, onChange, dark, subbg, border, textMute, banks, cards, isRetro }) {
  const { border: cardBorder } = cardChrome(isRetro, border);
  const bankList = (banks||[]).length > 0 ? banks : [{ id:"bank", name:"Bank", isDefault:true }];
  const options = [
    ...bankList.map(b => ({ v:`bank:${b.id}`, label:b.name, color:"#2563eb", icon:<BankIcon/> })),
    { v:"cash", label:"Cash", color:"#16a34a", icon:<CashIcon/> },
    ...(cards||[]).map(c => ({ v:`card:${c.id}`, label:c.name, color:"#7c3aed", icon:<CardIcon/> })),
  ];
  const normalised = value === "bank"
    ? `bank:${(bankList.find(b=>b.isDefault)||bankList[0]).id}`
    : value;
  return (
    <div style={{ display:"flex",gap:3,background:subbg,borderRadius:10,padding:3,border:cardBorder,flexWrap:"wrap" }}>
      {options.map(({ v, label, color, icon }) => (
        <button key={v} onClick={() => onChange(v)}
          style={{ flex:"1 1 auto",display:"flex",alignItems:"center",justifyContent:"center",gap:4,padding:"5px 8px",borderRadius:8,border:"none",cursor:"pointer",fontSize:12,fontWeight:600,
            background:normalised===v?color:"transparent",color:normalised===v?"#fff":textMute,transition:"all 0.15s",minWidth:64 }}>
          {icon}{label}
        </button>
      ))}
    </div>
  );
}

function SwipeableRow({ onDelete, children, border, dark, cardBg }) {
  const startX = useRef(null);
  const [offset, setOffset] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const THRESHOLD = 80, REVEAL = 72;

  function handleTouchStart(e) { startX.current = e.touches[0].clientX; }
  function handleTouchMove(e) {
    if (startX.current === null) return;
    const dx = e.touches[0].clientX - startX.current;
    if (dx < 0) setOffset(Math.max(dx, -REVEAL - 8));
    else if (offset < 0) setOffset(Math.min(0, offset + (dx * 0.3)));
  }
  function handleTouchEnd() {
    if (offset < -THRESHOLD) {
      haptic([10,40,10]); setDeleting(true);
      setTimeout(() => onDelete(), 280);
    } else { setOffset(0); }
    startX.current = null;
  }
  return (
    <div style={{ position:"relative",overflow:"hidden",opacity:deleting?0:1,transition:deleting?"opacity 0.25s":"none" }}>
      <div style={{ position:"absolute",right:0,top:0,bottom:0,width:REVEAL,background:"#ef4444",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:2 }}>
        <TrashIcon/><span style={{ fontSize:10,fontWeight:700,color:"#fff",letterSpacing:"0.05em" }}>DELETE</span>
      </div>
      <div onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}
        style={{ transform:`translateX(${offset}px)`,transition:offset===0&&!deleting?"transform 0.3s cubic-bezier(0.25,0.46,0.45,0.94)":"none",background:cardBg||"inherit",position:"relative",zIndex:1 }}>
        {children}
      </div>
    </div>
  );
}

function ReminderBanner({ item, onDismiss, onPay, dark }) {
  const isOverdue = item.daysUntil < 0, isDueToday = item.daysUntil === 0;
  const startX = useRef(null);
  const [offset, setOffset] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  function handleTouchStart(e) { startX.current = e.touches[0].clientX; }
  function handleTouchMove(e) { if (startX.current !== null) setOffset(e.touches[0].clientX - startX.current); }
  function handleTouchEnd() {
    if (Math.abs(offset) > 80) { setDismissed(true); setTimeout(() => onDismiss(item.id), 250); }
    else setOffset(0);
    startX.current = null;
  }
  const bg = isOverdue?(dark?"#450a0a":"#fef2f2"):isDueToday?(dark?"#431407":"#fff7ed"):(dark?"#422006":"#fffbeb");
  const borderC = isOverdue?(dark?"#7f1d1d":"#fca5a5"):isDueToday?(dark?"#92400e":"#fed7aa"):(dark?"#92400e":"#fde68a");
  const accent = isOverdue?"#ef4444":isDueToday?"#f97316":"#f59e0b";
  const label = isOverdue?`${Math.abs(item.daysUntil)}d overdue`:isDueToday?"Due today":`Due in ${item.daysUntil}d`;
  return (
    <div style={{ overflow:"hidden",marginBottom:8,opacity:dismissed?0:1,transition:"opacity 0.2s" }}>
      <div onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}
        style={{ background:bg,border:`1px solid ${borderC}`,borderRadius:14,padding:"10px 14px",display:"flex",alignItems:"center",gap:10,transform:`translateX(${offset}px)`,transition:offset===0?"transform 0.3s":"none",cursor:"grab",userSelect:"none" }}>
        <span style={{ flexShrink:0,display:"flex",color:accent }}><Glyph d={isOverdue?ICON_PATHS.alert:isDueToday?ICON_PATHS.bell:ICON_PATHS.clock} size={20}/></span>
        <div style={{ flex:1,minWidth:0 }}>
          <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:2 }}>
            <span style={{ fontSize:14,fontWeight:700,color:accent }}>{item.name}</span>
            <span style={{ fontSize:11,fontWeight:600,padding:"1px 7px",borderRadius:99,background:accent,color:onAccent(accent) }}>{label}</span>
          </div>
          <div style={{ fontSize:12,color:dark?"#9ca3af":"#6b7280" }}>₹{item.amount.toLocaleString("en-IN")} · due {item.dueDateStr}</div>
        </div>
        <div style={{ display:"flex",gap:6,flexShrink:0 }}>
          <button onClick={() => onPay(item,"bank")} style={{ background:dark?"#064e3b":"#d1fae5",color:dark?"#34d399":"#065f46",border:"none",borderRadius:9,padding:"5px 9px",fontSize:11,fontWeight:700,cursor:"pointer",display:"flex",alignItems:"center",gap:3 }}><BankIcon/>Pay</button>
          <button onClick={() => onDismiss(item.id)} style={{ background:"none",border:`1px solid ${borderC}`,borderRadius:9,padding:0,width:32,height:32,minWidth:32,minHeight:32,cursor:"pointer",color:dark?"#6b7280":"#9ca3af",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}><XIcon/></button>
        </div>
      </div>
      <div style={{ textAlign:"center",fontSize:10,color:dark?"#4b5563":"#d1d5db",marginTop:3 }}>← swipe to dismiss</div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// CATEGORY HELPERS - extracted so they're not recomputed inside render
// ════════════════════════════════════════════════════════════════════════════
function useCategoryHelpers(categories, dark, retro) {
  const getCatObj = useCallback((name) =>
    categories.find(c => c.name === name) || { name, colorIdx: 0 },
  [categories]);

  const getCatStyle = useCallback((name) => {
    const cat = getCatObj(name);
    if (retro) { const p = RETRO_CAT_PALETTE[cat.colorIdx % RETRO_CAT_PALETTE.length]; return { background:p.bg, color:p.text }; }
    const p = CAT_PALETTE[cat.colorIdx % CAT_PALETTE.length];
    return dark ? { background: p.darkBg, color: p.darkText } : { background: p.bg, color: p.text };
  }, [getCatObj, dark, retro]);

  const getCatAccent = useCallback((name) => {
    const cat = getCatObj(name);
    if (retro) { return RETRO_CAT_PALETTE[cat.colorIdx % RETRO_CAT_PALETTE.length].text; }
    const p = CAT_PALETTE[cat.colorIdx % CAT_PALETTE.length];
    return dark ? p.darkText : p.text;
  }, [getCatObj, dark, retro]);

  return { getCatStyle, getCatAccent };
}

// ════════════════════════════════════════════════════════════════════════════
// PIN LOCK
// ════════════════════════════════════════════════════════════════════════════
function PinLock({ onUnlock, dark, accent, isRetro, userName }) {
  const safeAccent = accent || (isRetro ? (dark?RETRO_THEME_DARK.orange:RETRO_THEME.orange) : "#4f46e5");
  const hasPin = hasStoredPin();
  const hasCred = !!loadBioCred();
  const [mode, setMode] = useState(hasPin ? "enter" : "setup");
  const [digits, setDigits] = useState([]);
  const [setupLen, setSetupLen] = useState(4);
  const pinLen = mode === "enter" ? getPinLength() : setupLen;
  const [tempPin, setTempPin] = useState("");
  const [shake, setShake] = useState(false);
  const [bioAvail, setBioAvail] = useState(false);
  const [bioError, setBioError] = useState("");
  const [bioLoading, setBioLoading] = useState(false);
  const [offerBioSetup, setOfferBioSetup] = useState(false);
  const [lockUntil, setLockUntil] = useState(() => getPinLock().until);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const didAttemptBio = useRef(false);
  // FIX: the auto-submit setTimeout was never cleared, so unmounting mid-entry
  // fired a state update on a dead component.
  const submitTimer = useRef(null);
  const shakeTimer = useRef(null);
  const alive = useRef(true);
  useEffect(() => () => {
    alive.current = false;
    clearTimeout(submitTimer.current);
    clearTimeout(shakeTimer.current);
  }, []);

  const lockedOut = lockUntil > nowTs;
  const lockSecondsLeft = lockedOut ? Math.ceil((lockUntil - nowTs) / 1000) : 0;

  // Tick only while a lockout is actually counting down.
  useEffect(() => {
    if (!lockedOut) return;
    const t = setInterval(() => setNowTs(Date.now()), 500);
    return () => clearInterval(t);
  }, [lockedOut]);

  useEffect(() => { isBiometricAvailable().then(v => { if (alive.current) setBioAvail(v); }); }, []);
  useEffect(() => {
    if (mode === "enter" && bioAvail && hasCred && !didAttemptBio.current) {
      didAttemptBio.current = true; tryVerify();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, bioAvail, hasCred]);

  async function tryVerify() {
    setBioError(""); setBioLoading(true);
    try { await verifyBiometric(); onUnlock(); }
    catch (e) {
      if (e.message === "no-cred") setBioError("No biometric registered - use PIN");
      else if (e.name === "NotAllowedError") setBioError("");
      else setBioError("Biometric failed - use PIN");
    } finally { setBioLoading(false); }
  }
  async function tryRegister() {
    setBioError(""); setBioLoading(true);
    try { await registerBiometric(); setOfferBioSetup(false); onUnlock(); }
    catch { setOfferBioSetup(false); onUnlock(); }
    finally { setBioLoading(false); }
  }
  function press(d) {
    if (lockedOut || digits.length >= pinLen) return;
    const next = [...digits, d];
    setDigits(next);
    if (next.length === pinLen) {
      clearTimeout(submitTimer.current);
      submitTimer.current = setTimeout(() => submit(next), 120);
    }
  }
  function del() { setDigits(p => p.slice(0, -1)); }
  function reject() {
    if (!alive.current) return;
    setShake(true); setDigits([]);
    clearTimeout(shakeTimer.current);
    shakeTimer.current = setTimeout(() => { if (alive.current) setShake(false); }, 500);
  }
  async function submit(entered) {
    const pin = entered.join("");
    if (mode === "setup") { setTempPin(pin); setDigits([]); setMode("confirm"); return; }
    if (mode === "confirm") {
      if (pin !== tempPin) { setBioError("PINs didn't match - start again"); setTempPin(""); setMode("setup"); reject(); return; }
      // FIX: was storageSet(KEYS.PIN, pin) - plain text on disk.
      await setPin(pin);
      if (!alive.current) return;
      setBioError("");
      if (bioAvail && !loadBioCred()) setOfferBioSetup(true);
      else onUnlock();
      return;
    }
    if (lockedOut) return;
    const ok = await verifyPin(pin);
    if (!alive.current) return;
    if (ok) { clearPinLock(); setLockUntil(0); setBioError(""); onUnlock(); return; }
    const { fails, until } = recordPinFailure();
    setLockUntil(until); setNowTs(Date.now());
    const left = PIN_MAX_ATTEMPTS - fails;
    setBioError(until > Date.now() ? "" : left > 0 && left <= 2 ? `${left} attempt${left === 1 ? "" : "s"} left` : "");
    reject();
  }

  const bg       = isRetro ? (dark?RETRO_THEME_DARK.bg:RETRO_THEME.bg)       : dark ? tn("#030712") : "#f8fafc";
  const card     = isRetro ? (dark?RETRO_THEME_DARK.cardBg:RETRO_THEME.cardBg)   : dark ? tn("#111827") : "#ffffff";
  const textMain = isRetro ? (dark?RETRO_THEME_DARK.textMain:RETRO_THEME.textMain) : dark ? "#f9fafb" : tn("#111827");
  const textMute = isRetro ? (dark?RETRO_THEME_DARK.textMute:RETRO_THEME.textMute) : dark ? "#6b7280" : "#9ca3af";
  const inkBorder = isRetro ? (dark?RETRO_THEME_DARK.border:RETRO_THEME.border) : (dark ? tn("#1f2937") : "#e5e7eb");

  if (offerBioSetup) return (
    <div className={isRetro?"retro-sharp":undefined} style={{ minHeight:"100vh",background:bg,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"'DM Sans',sans-serif",padding:24 }}>
      {isRetro && <style>{`.retro-sharp, .retro-sharp *, .retro-sharp *::before, .retro-sharp *::after { border-radius:0 !important; } .retro-sharp { font-family:'Space Grotesk','DM Sans',sans-serif !important; } .retro-sharp [style*="monospace"] { font-family:'Space Mono',monospace !important; }`}</style>}
      <div style={{ width:"100%",maxWidth:320,display:"flex",flexDirection:"column",alignItems:"center",gap:12 }}>
        <IconTile d={ICON_PATHS.key} size={64} round={20}/>
        <h1 style={{ margin:0,fontSize:22,fontWeight:isRetro?800:700,color:textMain,textAlign:"center",letterSpacing:"-0.5px" }}>Enable Face ID / Fingerprint?</h1>
        <p style={{ margin:"0 0 24px",fontSize:13,color:textMute,textAlign:"center",lineHeight:1.6 }}>Skip the PIN next time and unlock instantly with your device biometrics.</p>
        {bioError && <p style={{ margin:"0 0 8px",fontSize:12,color:"#ef4444",textAlign:"center" }}>{bioError}</p>}
        <button onClick={tryRegister} disabled={bioLoading} style={{ width:"100%",padding:14,border:isRetro?`2.5px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:"none",background:safeAccent,color:isRetro?(dark?onAccent(safeAccent):RETRO_THEME.border):onAccent(safeAccent),fontSize:15,fontWeight:isRetro?800:700,cursor:"pointer",opacity:bioLoading?0.7:1,boxShadow:isRetro?rShadow(3):"none" }}>
          {bioLoading ? "Setting up…" : "Enable Biometrics"}
        </button>
        <button onClick={() => { setOfferBioSetup(false); onUnlock(); }} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,fontSize:13,textDecoration:"underline" }}>Skip for now</button>
      </div>
    </div>
  );

  const firstName = (userName||"").trim().split(" ")[0];
  const title = mode === "setup" ? "Set a PIN" : mode === "confirm" ? "Confirm PIN" : firstName ? `Welcome back, ${firstName}` : "Welcome back";
  const subtitle = mode === "setup" ? `Choose a ${setupLen}-digit PIN to secure your data`
    : mode === "confirm" ? "Re-enter your PIN to confirm"
    : hasCred ? "Unlock with biometrics or enter your PIN"
    : "Enter your PIN to continue";
  const padDisabled = lockedOut;

  return (
    <div className={isRetro?"retro-sharp":undefined} style={{ minHeight:"100vh",background:bg,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"'DM Sans',sans-serif",padding:24 }}>
      <style>{`
        @keyframes shake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-8px)}40%,80%{transform:translateX(8px)}}
        ${isRetro ? `.retro-sharp, .retro-sharp *, .retro-sharp *::before, .retro-sharp *::after { border-radius:0 !important; } .retro-sharp { font-family:'Space Grotesk','DM Sans',sans-serif !important; } .retro-sharp [style*="monospace"] { font-family:'Space Mono',monospace !important; }` : ``}
      `}</style>
      <div style={{ width:"100%",maxWidth:320,display:"flex",flexDirection:"column",alignItems:"center",gap:8 }}>
        <div style={{ marginBottom:4 }}><IconTile d={ICON_PATHS.lock} size={60} round={18}/></div>
        <h1 style={{ margin:0,fontSize:22,fontWeight:isRetro?800:700,color:textMain,letterSpacing:"-0.5px",textAlign:"center" }}>{title}</h1>
        <p style={{ margin:"0 0 28px",fontSize:13,color:textMute,textAlign:"center" }}>{subtitle}</p>
        {lockedOut && (
          <p style={{ margin:"-20px 0 20px",fontSize:13,fontWeight:600,color:"#ef4444",textAlign:"center" }}>
            Too many attempts — try again in {lockSecondsLeft}s
          </p>
        )}
        {mode === "setup" && digits.length === 0 && (
          <button onClick={() => setSetupLen(l => (l === 4 ? 6 : 4))} style={{ margin:"-16px 0 16px",background:"none",border:"none",cursor:"pointer",color:textMute,fontSize:12,textDecoration:"underline" }}>
            Use a {setupLen === 4 ? 6 : 4}-digit PIN instead
          </button>
        )}
        <div style={{ display:"flex",gap:14,marginBottom:32,animation:shake?"shake 0.4s ease":"none" }}>
          {Array.from({ length: pinLen }, (_, i) => i).map(i => (
            <div key={i} style={{ width:14,height:14,background:digits.length>i?safeAccent:(isRetro?(dark?RETRO_THEME_DARK.cardBg:RETRO_THEME.cardBg):dark?tn("#1f2937"):"#e5e7eb"),border:isRetro?`2px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:`2px solid ${digits.length>i?safeAccent:(dark?tn("#374151"):"#d1d5db")}`,transition:"background 0.15s" }} />
          ))}
        </div>
        <div style={{ display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12,width:"100%",maxWidth:280 }}>
          {[1,2,3,4,5,6,7,8,9,"",0,"⌫"].map((k,i) => (
            k === "" ? <div key={i}/> :
            <button key={i} onClick={() => k==="⌫" ? del() : press(k)} disabled={padDisabled}
              style={{ height:64,opacity:padDisabled?0.4:1,border:isRetro?`2px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:`1px solid ${inkBorder}`,background:k==="⌫"?(isRetro?(dark?RETRO_THEME_DARK.subbg:RETRO_THEME.subbg):dark?tn("#1f2937"):"#f3f4f6"):card,color:textMain,fontSize:k==="⌫"?20:22,fontWeight:isRetro?800:600,cursor:"pointer",fontFamily:"'DM Mono',monospace",boxShadow:isRetro?"2px 2px 0px 0px rgba(14,28,84,0.35)":"none" }}>
              {k}
            </button>
          ))}
        </div>
        {mode === "enter" && bioAvail && (
          <button onClick={tryVerify} disabled={bioLoading}
            style={{ marginTop:20,display:"flex",alignItems:"center",gap:8,background:isRetro?card:"none",border:isRetro?`2px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:`1px solid ${dark?tn("#374151"):"#e5e7eb"}`,padding:"10px 20px",cursor:"pointer",color:isRetro?(dark?RETRO_THEME_DARK.textMain:RETRO_THEME.textMain):dark?"#9ca3af":"#6b7280",fontSize:13,fontWeight:isRetro?700:500,opacity:bioLoading?0.6:1 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}>
              <path d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 008 11a4 4 0 118 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0015.171 17m3.839-1.132c.09-.52.138-1.05.138-1.587 0-3.038-1.362-5.762-3.509-7.6"/>
            </svg>
            {bioLoading ? "Verifying…" : hasCred ? "Use Face ID / Fingerprint" : "Set up Biometrics"}
          </button>
        )}
        {bioError && <p style={{ margin:"8px 0 0",fontSize:12,color:"#ef4444",textAlign:"center" }}>{bioError}</p>}
        {mode === "setup" && (
          <button onClick={() => { storageSet(KEYS.PIN_SKIP, true); onUnlock(); }} style={{ marginTop:16,background:"none",border:"none",cursor:"pointer",color:textMute,fontSize:12,textDecoration:"underline" }}>Skip — don't use a PIN</button>
        )}
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// CATEGORY BUBBLES (donut chart)
// ════════════════════════════════════════════════════════════════════════════
function CategoryBubbles({ categories, catTotals, getCatStyle, getCatAccent, onSelect, dark, cardBg, border, textMute, open, setOpen, isRetro }) {
  const { border: cardBorder, shadow: cardShadow, radius: R_card } = cardChrome(isRetro, border);
  const [hovered, setHovered] = useState(null);
  const [animated, setAnimated] = useState(false);
  const totalSpent = useMemo(() => Object.values(catTotals).reduce((s,v) => s+v, 0), [catTotals]);
  const sorted = useMemo(() => [...categories].sort((a,b) => (catTotals[b.name]||0)-(catTotals[a.name]||0)), [categories, catTotals]);

  useEffect(() => {
    if (open) { const t = setTimeout(() => setAnimated(true), 50); return () => clearTimeout(t); }
    else setAnimated(false);
  }, [open]);

  const R=72, SW=24, CX=90, CY=90, circ=2*Math.PI*R;
  const slices = sorted.filter(c => catTotals[c.name]>0).map(c => ({ name:c.name, value:catTotals[c.name], accent:getCatAccent(c.name) }));
  let cumPct = 0;
  const segments = slices.map(s => {
    const pct = s.value / totalSpent;
    const offset = circ * (1 - cumPct);
    const dash = animated ? circ * pct : 0;
    cumPct += pct;
    return { ...s, pct, dash, offset };
  });
  const active = hovered ? segments.find(s => s.name===hovered) : null;
  const displayVal = active ? active.value : totalSpent;
  const displayLabel = active ? active.name : "Total";

  return (
    <div style={{ marginBottom:12 }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center",background:cardBg,border:cardBorder,borderRadius:R_card===0?0:(open?"16px 16px 0 0":16),boxShadow:open?"none":cardShadow,padding:"10px 14px",cursor:"pointer" }}>
        <div style={{ display:"flex",alignItems:"center",gap:8 }}>
          <span style={{ fontSize:13,fontWeight:600,color:dark?"#f9fafb":tn("#111827") }}>Categories</span>
          {totalSpent>0 && <span style={{ fontSize:12,color:textMute }}>₹{totalSpent.toLocaleString("en-IN")} total</span>}
        </div>
        <div style={{ transform:open?"rotate(180deg)":"rotate(0deg)",transition:"transform 0.2s" }}>
          <ChevDown color={textMute}/>
        </div>
      </button>
      {open && (
        <div style={{ background:cardBg,border:cardBorder,borderTop:"none",borderRadius:R_card===0?0:"0 0 16px 16px",padding:"12px 14px 14px",boxShadow:cardShadow }}>
          {totalSpent > 0 && (
            <div style={{ display:"flex",alignItems:"center",gap:12,marginBottom:14,paddingBottom:14,borderBottom:`1px solid ${dark?tn("#1f2937"):"#f3f4f6"}` }}>
              <svg width="180" height="180" viewBox="0 0 180 180" style={{ flexShrink:0,overflow:"visible" }}>
                <circle cx={CX} cy={CY} r={R} fill="none" stroke={dark?tn("#1f2937"):"#f3f4f6"} strokeWidth={SW}/>
                {segments.map(seg => (
                  <circle key={seg.name} cx={CX} cy={CY} r={R} fill="none" stroke={seg.accent}
                    strokeWidth={hovered===seg.name?SW+5:SW}
                    strokeDasharray={`${seg.dash} ${circ}`}
                    strokeDashoffset={seg.offset}
                    strokeLinecap="butt"
                    style={{ transform:"rotate(-90deg)",transformOrigin:`${CX}px ${CY}px`,transition:"stroke-dasharray 0.6s ease,stroke-width 0.15s",cursor:"pointer" }}
                    onMouseEnter={() => setHovered(seg.name)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => { onSelect(seg.name); }}
                  />
                ))}
                <text x={CX} y={CY-6} textAnchor="middle" style={{ fontSize:10,fill:textMute,fontFamily:"DM Sans,sans-serif" }}>{displayLabel}</text>
                <text x={CX} y={CY+12} textAnchor="middle" style={{ fontSize:15,fontWeight:700,fill:dark?"#f9fafb":tn("#111827"),fontFamily:"DM Mono,monospace" }}>₹{displayVal.toLocaleString("en-IN")}</text>
              </svg>
              <div style={{ flex:1,display:"flex",flexDirection:"column",gap:6 }}>
                {segments.map(seg => (
                  <button key={seg.name} onMouseEnter={() => setHovered(seg.name)} onMouseLeave={() => setHovered(null)}
                    onClick={() => { onSelect(seg.name); }}
                    style={{ display:"flex",alignItems:"center",gap:6,background:hovered===seg.name?(dark?"rgba(255,255,255,0.05)":"rgba(0,0,0,0.03)"):"transparent",border:"none",borderRadius:8,padding:"3px 6px",cursor:"pointer",width:"100%",textAlign:"left" }}>
                    <div style={{ width:8,height:8,borderRadius:"50%",background:seg.accent,flexShrink:0 }}/>
                    <span style={{ flex:1,fontSize:11,color:dark?"#d1d5db":tn("#374151"),fontWeight:hovered===seg.name?600:400,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis" }}>{seg.name}</span>
                    <span style={{ fontSize:11,fontWeight:700,color:seg.accent,fontFamily:"'DM Mono',monospace" }}>{Math.round(seg.pct*100)}%</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {sorted.map(cat => {
            const spent = catTotals[cat.name] || 0;
            const pct = totalSpent > 0 ? Math.round((spent/totalSpent)*100) : 0;
            const cs = getCatStyle(cat.name);
            const acc = getCatAccent(cat.name);
            return (
              <button key={cat.name} onClick={() => { onSelect(cat.name); }}
                style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"8px 0",background:"none",border:"none",cursor:"pointer",borderBottom:`1px solid ${dark?tn("#1f2937"):"#f3f4f6"}` }}>
                <span style={{ ...cs,width:28,height:28,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:800,flexShrink:0 }}>{cat.name[0]}</span>
                <div style={{ flex:1,textAlign:"left" }}>
                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:4 }}>
                    <span style={{ fontSize:13,fontWeight:600,color:dark?"#f9fafb":tn("#111827") }}>{cat.name}</span>
                    <span style={{ fontSize:12,fontWeight:700,color:acc,fontFamily:"'DM Mono',monospace" }}>{spent>0?`₹${spent.toLocaleString("en-IN")}`:"-"}</span>
                  </div>
                  <div style={{ width:"100%",height:5,borderRadius:99,background:dark?tn("#1f2937"):"#f3f4f6",overflow:"hidden" }}>
                    <div style={{ height:5,borderRadius:99,width:`${pct}%`,background:acc,transition:"width 0.5s ease" }}/>
                  </div>
                </div>
                <span style={{ fontSize:11,color:textMute,minWidth:28,textAlign:"right" }}>{pct>0?`${pct}%`:""}</span>
              </button>
            );
          })}
          {sorted.every(c => !catTotals[c.name]) && (
            <p style={{ margin:0,fontSize:13,color:textMute,textAlign:"center",padding:"8px 0" }}>No expenses yet across any category.</p>
          )}
        </div>
      )}
    </div>
  );
}
function SettingsSection({ title, icon, open, onToggle, border, textMain, textMute, children }) {
  return (
    <div style={{ borderBottom:`1px solid ${border}` }}>
      <button onClick={onToggle} aria-expanded={!!open} style={{ width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 0",background:"none",border:"none",cursor:"pointer",fontFamily:"inherit" }}>
        <div style={{ display:"flex",alignItems:"center",gap:10 }}>{icon}<span style={{ fontSize:14,fontWeight:600,color:textMain }}>{title}</span></div>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform:open?"rotate(180deg)":"none",transition:"transform 0.2s",flexShrink:0 }}><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      {open && <div style={{ paddingBottom:4 }}>{children}</div>}
    </div>
  );
}

function ExpenseDateList({ grouped, dailyTotal, today, dark, cardBg, border, subbg, textMute, getCatStyle, editExpense, deleteExpense, setDrillCat, isRetro, onRefund, expandAll }) {
  const { border: cardBorder, shadow: cardShadow, radius: R_card } = cardChrome(isRetro, border);
  const sortedDates = useMemo(() => Object.keys(grouped).sort((a,b) => new Date(b)-new Date(a)), [grouped]);
  const [openDates, setOpenDates] = useState(() => {
    const init = {};
    sortedDates.forEach(d => { init[d] = d===today; });
    return init;
  });

  // Keep openDates in sync as new dates appear, always open today
  useEffect(() => {
    setOpenDates(prev => {
      const next = { ...prev };
      sortedDates.forEach(d => { if (!(d in next)) next[d] = false; });
      if (!next[today]) next[today] = true;
      return next;
    });
  }, [sortedDates.join(","), today]);

  function toggle(dk) { if (dk === today) return; setOpenDates(p => ({ ...p, [dk]: !p[dk] })); }

  // FIX (mobile icon fit): 4px padding around a 14px icon gave a ~22px tap
  // target, well under the ~32-36px minimum for reliable mobile tapping. Now a
  // fixed 32x32 flex-centered hit area so Edit/Trash icons sit dead-center.
  const btnDanger = { background:"none",border:"none",cursor:"pointer",color:textMute,padding:0,width:32,height:32,minWidth:32,minHeight:32,borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 };

  return (
    <div style={{ background:cardBg,border:cardBorder,borderRadius:R_card,overflow:"hidden",boxShadow:cardShadow }}>
      <div style={{ padding:"12px 16px",borderBottom:`1px solid ${border}` }}>
        <h2 style={{ margin:0,fontSize:14,fontWeight:600 }}>All Expenses</h2>
      </div>
      {sortedDates.map((dk, idx) => {
        const daySpend = dailyTotal[dk] || 0;
        const isToday = dk===today;
        const isOpen = expandAll || openDates[dk];   // search results open every day
        const items = grouped[dk];
        const isLast = idx === sortedDates.length-1;
        return (
          <div key={dk} style={{ borderBottom:!isLast||isOpen?`1px solid ${border}`:"none" }}>
            <div onClick={() => toggle(dk)}
              style={{ padding:"10px 16px",display:"flex",justifyContent:"space-between",alignItems:"center",background:isToday?(dark?"rgba(79,70,229,0.08)":"rgba(79,70,229,0.04)"):subbg,cursor:isToday?"default":"pointer",userSelect:"none",borderBottom:isOpen?`1px solid ${border}`:"none" }}>
              <div style={{ display:"flex",alignItems:"center",gap:8 }}>
                {isToday && <span style={{ fontSize:10,fontWeight:700,padding:"1px 6px",borderRadius:99,background:"#4f46e5",color:"#fff",letterSpacing:"0.05em" }}>TODAY</span>}
                <span style={{ fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:isToday?(dark?"#818cf8":"#4f46e5"):textMute }}>{formatDate(dk)}</span>
                <span style={{ fontSize:11,color:textMute }}>{items.length} item{items.length!==1?"s":""}</span>
              </div>
              <div style={{ display:"flex",alignItems:"center",gap:8 }}>
                <span style={{ fontSize:12,fontWeight:800,fontFamily:"'DM Mono',monospace",color:"#ef4444",background:dark?"rgba(239,68,68,0.1)":"#fff1f2",padding:"1px 8px",borderRadius:99 }}>-₹{daySpend.toLocaleString("en-IN")}</span>
                {!isToday && (
                  <div style={{ transform:isOpen?"rotate(180deg)":"rotate(0deg)",transition:"transform 0.2s",flexShrink:0 }}>
                    <ChevDown color={textMute}/>
                  </div>
                )}
              </div>
            </div>
            {isOpen && items.map((item, i) => (
              <SwipeableRow key={item.id} onDelete={() => deleteExpense(item.id)} border={border} dark={dark} cardBg={cardBg}>
                <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",padding:"11px 16px",borderBottom:i<items.length-1?`1px solid ${border}`:"none",borderLeft:item.trip?"3px solid #f97316":"3px solid transparent",background:item.trip?(dark?"rgba(249,115,22,0.06)":"rgba(249,115,22,0.04)"):"transparent" }}>
                  <div style={{ display:"flex",alignItems:"center",gap:10 }}>
                    <span style={{ ...getCatStyle(item.category),padding:"3px 9px",borderRadius:99,fontSize:11,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap" }}
                      onClick={() => setDrillCat(item.category)}>{item.category}</span>
                    <div>
                      <div style={{ display:"flex",alignItems:"center",gap:6 }}>
                        <p style={{ margin:0,fontSize:14,fontWeight:700 }}>
                          {item.fxCurrency
                            ? <>{getCurrency(item.fxCurrency).symbol}{Number(item.fxAmount).toLocaleString("en-IN")} <span style={{ fontSize:11,fontWeight:500,color:textMute }}>(₹{item.amount.toLocaleString("en-IN")})</span></>
                            : <>₹{item.amount.toLocaleString("en-IN")}</>}
                        </p>
                        {(() => { const b = paySourceBadge(item.paySource, dark); return (
                          <span style={{ display:"flex",alignItems:"center",gap:2,fontSize:10,fontWeight:600,padding:"1px 5px",borderRadius:6,background:b.bg,color:b.color }}>
                            {b.icon}{b.label}
                          </span>
                        ); })()}
                        {item.trip && (
                          <span style={{ display:"flex",alignItems:"center",gap:2,fontSize:10,fontWeight:600,padding:"1px 5px",borderRadius:6,background:dark?"rgba(249,115,22,0.15)":"#fff7ed",color:"#f97316" }}>
                            {item.trip}
                          </span>
                        )}
                        {Number(item.refunded) > 0 && (
                          <span style={{ fontSize:10,fontWeight:600,padding:"1px 5px",borderRadius:6,background:dark?"rgba(22,163,74,0.15)":"#dcfce7",color:"#16a34a" }}>
                            ↩ ₹{Number(item.refunded).toLocaleString("en-IN")} refunded
                          </span>
                        )}
                      </div>
                      {item.note && <p style={{ margin:0,fontSize:12,color:textMute }}>{item.note}</p>}
                    </div>
                  </div>
                  <div style={{ display:"flex",gap:4 }}>
                    <button onClick={() => { haptic(5); editExpense(item); }} style={btnDanger} aria-label="Edit"><EditIcon/></button>
                    {onRefund && item.amount > 0 && <button onClick={() => { haptic(5); onRefund(item); }} style={{ ...btnDanger,fontSize:15 }} title="Record a refund" aria-label="Record a refund">↩</button>}
                    <button onClick={() => { haptic([10,40,10]); deleteExpense(item.id); }} style={btnDanger} aria-label="Delete"><TrashIcon/></button>
                  </div>
                </div>
              </SwipeableRow>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function EmiTab({ dark, cardBg, border, textMute, textMain, subbg, inputBg, inputBorder, showToast, today, accent, emis: emisProp, setEmis: setEmisProp, mny, isRetro, onPayEmi, onMarkPaid }) {
  const { border: cardBorder, shadow: cardShadow, radius: R_card } = cardChrome(isRetro, border);
  const safeAccent = accent || "#4f46e5";
  // FIX: this component used to keep its own copy of the EMI list, seeded from
  // storage, as a fallback - and both it and App persisted to KEYS.EMI on every
  // change. App always passes the props, so the local copy was dead weight and
  // a second writer to the same key. Owned by App now, full stop.
  const emis = emisProp || [];
  const setEmis = setEmisProp;
  const [showForm, setShowForm] = useState(false);
  const [loanName, setLoanName] = useState("");
  const [principal, setPrincipal] = useState("");
  const [rate, setRate] = useState("");
  const [tenure, setTenure] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [editId, setEditId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [dueDay, setDueDay] = useState("5"); // day-of-month EMI is due
  const [prepay, setPrepay] = useState("");  // prepayment calculator input

  // Persistence lives in App - see the KEYS.EMI effect there.

  const inputStyle = { background:inputBg,border:`1px solid ${inputBorder}`,color:textMain,borderRadius:12,padding:"8px 12px",fontSize:14,outline:"none",width:"100%",boxSizing:"border-box" };
  const btnPrimary = { background:safeAccent,color:onAccent(safeAccent),border:"none",borderRadius:12,padding:"10px 16px",fontSize:14,fontWeight:600,cursor:"pointer" };
  const btnSecondary = { background:dark?tn("#374151"):"#f3f4f6",color:dark?"#d1d5db":tn("#374151"),border:"none",borderRadius:12,padding:"8px 12px",fontSize:13,fontWeight:500,cursor:"pointer" };
  // FIX (mobile icon fit): 4px padding around a 14px icon gave a ~22px tap
  // target, well under the ~32-36px minimum for reliable mobile tapping. Now a
  // fixed 32x32 flex-centered hit area so Edit/Trash icons sit dead-center.
  const btnDanger = { background:"none",border:"none",cursor:"pointer",color:textMute,padding:0,width:32,height:32,minWidth:32,minHeight:32,borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 };

  function resetForm() { setLoanName(""); setPrincipal(""); setRate(""); setTenure(""); setStartDate(today); setDueDay("5"); setEditId(null); setShowForm(false); }

  function saveEmi() {
    // FIX: the old checks were `p <= 0` / `t <= 0`, which pass for NaN and
    // Infinity (both comparisons are false), and MAX_AMOUNT was never enforced
    // here even though isValidAmount existed for exactly this.
    const p = Number(principal), r = Number(rate), t = Math.floor(Number(tenure));
    if (!loanName.trim()) { showToast("Give the loan a name."); return; }
    if (!isValidAmount(p)) { showToast("Enter a principal between 1 and 1,00,00,000."); return; }
    if (!Number.isFinite(r) || r < 0 || r > 100) { showToast("Enter a rate between 0 and 100%."); return; }
    if (!Number.isFinite(t) || t <= 0 || t > MAX_TENURE) { showToast(`Enter a tenure between 1 and ${MAX_TENURE} months.`); return; }
    const emi = Math.round(calcEMI(p, r, t));
    if (!(emi > 0)) { showToast("Couldn't compute an EMI from those numbers."); return; }
    const dd = Math.max(1,Math.min(28,Number(dueDay)||5));
    const entry = { id:editId||uid(), name:loanName.trim(), principal:p, rate:r, tenure:t, emi, startDate, dueDay:dd, paidMonths:editId?(emis.find(e=>e.id===editId)?.paidMonths||[]):[] };
    if (editId) { setEmis(prev => prev.map(e => e.id===editId?entry:e)); showToast("EMI updated!"); }
    else { setEmis(prev => [...prev, entry]); showToast("EMI loan added!"); }
    resetForm();
  }
  function deleteEmi(id) { setEmis(prev => prev.filter(e => e.id!==id)); showToast("Loan removed."); }
  // The payment itself lives in App (payEmiLoan) so this button and the
  // reminder banner can never drift apart again.
  function payEmi(loan) { if (onPayEmi) onPayEmi(loan.id, "bank"); }
  function editEmi(loan) { setEditId(loan.id); setLoanName(loan.name); setPrincipal(loan.principal); setRate(loan.rate); setTenure(loan.tenure); setStartDate(loan.startDate); setDueDay(String(loan.dueDay||5)); setShowForm(true); }

  const totalEmi = emis.reduce((s,e) => s+e.emi, 0);

  return (
    <div style={{ paddingBottom:20 }}>
      {emis.length>0 && (
        <div style={{ background:dark?"linear-gradient(135deg,#172554,#1e1b4b)":"linear-gradient(135deg,#eff6ff,#eef2ff)",border:dark?"1px solid #1e3a8a":"1px solid #bfdbfe",borderRadius:16,padding:16,marginBottom:12,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
          <div>
            <p style={{ margin:0,fontSize:11,fontWeight:600,textTransform:"uppercase",letterSpacing:"0.08em",color:dark?"#93c5fd":"#2563eb" }}>Total EMI / Month</p>
            <p className={mny} style={{ margin:"4px 0 0",fontSize:28,fontWeight:800,fontFamily:"monospace",color:dark?"#93c5fd":"#1d4ed8",letterSpacing:"-1px" }}>₹{totalEmi.toLocaleString("en-IN")}</p>
          </div>
          <IconTile d={ICON_PATHS.bank} size={44}/>
        </div>
      )}
      {!showForm
        ? <button onClick={() => setShowForm(true)} style={{ ...btnPrimary,width:"100%",marginBottom:12,display:"flex",alignItems:"center",justifyContent:"center",gap:6 }}><PlusIcon/> Add Loan / EMI</button>
        : <div style={{ background:cardBg,border:cardBorder,borderRadius:R_card,padding:16,marginBottom:12,boxShadow:cardShadow }}>
            <h2 style={{ margin:"0 0 12px",fontSize:14,fontWeight:700,color:textMain }}>{editId?"Edit Loan":"New Loan / EMI"}</h2>
            <input value={loanName} onChange={e => setLoanName(e.target.value)} placeholder="Loan name (e.g. Home Loan)" style={{ ...inputStyle,marginBottom:8 }}/>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Principal (₹)</p><input type="number" inputMode="decimal" value={principal} onChange={e => setPrincipal(e.target.value)} placeholder="500000" style={inputStyle}/></div>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Annual Rate (%)</p><input type="number" inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} placeholder="8.5" style={inputStyle}/></div>
            </div>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Tenure (months, max 600)</p><input type="number" inputMode="numeric" value={tenure} onChange={e => setTenure(e.target.value)} placeholder="60" max="600" style={inputStyle}/></div>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Start date</p><input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={inputStyle}/></div>
            </div>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
              <div>
                <p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Due day of month</p>
                <input type="number" inputMode="numeric" value={dueDay} onChange={e => setDueDay(e.target.value)} placeholder="5" min="1" max="28" style={inputStyle}/>
                <p style={{ margin:"3px 0 0",fontSize:10,color:textMute }}>Reminder 3 days before</p>
              </div>
            </div>
            {principal>0 && rate>=0 && tenure>0 && (
              <div style={{ background:dark?tn("#1f2937"):"#f8fafc",borderRadius:10,padding:"10px 12px",marginBottom:8 }}>
                <p style={{ margin:0,fontSize:12,color:textMute }}>Monthly EMI</p>
                <p style={{ margin:"2px 0 0",fontSize:22,fontWeight:800,color:safeAccent,fontFamily:"monospace" }}>₹{Math.round(calcEMI(Number(principal),Number(rate),Math.min(Number(tenure),MAX_TENURE))).toLocaleString("en-IN")}</p>
                <p style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>Total payable: ₹{Math.round(calcEMI(Number(principal),Number(rate),Math.min(Number(tenure),MAX_TENURE))*Math.min(Number(tenure),MAX_TENURE)).toLocaleString("en-IN")}</p>
              </div>
            )}
            <div style={{ display:"flex",gap:8 }}><button onClick={saveEmi} style={{ ...btnPrimary,flex:1 }}>{editId?"Update":"Add Loan"}</button><button onClick={resetForm} style={btnSecondary}>Cancel</button></div>
          </div>
      }
      {emis.length===0 && !showForm && (
        <div style={{ background:cardBg,border:cardBorder,borderRadius:R_card,padding:40,textAlign:"center",boxShadow:cardShadow }}>
          <div style={{ marginBottom:8 }}><IconTile d={ICON_PATHS.bank} size={52}/></div>
          <p style={{ margin:0,fontSize:14,fontWeight:600,color:textMain }}>No loans tracked yet</p>
          <p style={{ margin:"4px 0 0",fontSize:12,color:textMute }}>Add home loan, car loan, personal loan EMIs</p>
        </div>
      )}
      {emis.map(loan => {
        const monthKey = today.slice(0,7);
        const paidThisMonth = (loan.paidMonths||[]).includes(monthKey);
        const dueMonth = getEmiDueMonth(loan, today);
        const behind = dueMonth < monthKey;            // an earlier month is still unpaid
        const fullyPaid = (loan.paidMonths||[]).length >= Number(loan.tenure);
        const canPay = !fullyPaid && dueMonth <= monthKey;
        const dueLabel = (() => { const [yy,mm] = dueMonth.split("-"); return `${MONTH_LABELS[Number(mm)-1]} ${yy}`; })();
        const paidCount = (loan.paidMonths||[]).length;
        const remaining = loan.tenure - paidCount;
        const paidPct = Math.round((paidCount/loan.tenure)*100);
        const isExpanded = expandedId === loan.id;
        const amortization = isExpanded ? buildAmortization(loan.principal, loan.rate, loan.tenure) : [];
        return (
          <div key={loan.id} style={{ background:cardBg,border:cardBorder,borderRadius:R_card,marginBottom:10,overflow:"hidden",boxShadow:cardShadow }}>
            <div style={{ padding:"14px 16px" }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8 }}>
                <div>
                  <p style={{ margin:0,fontSize:15,fontWeight:700,color:textMain }}>{loan.name}</p>
                  <p className={mny} style={{ margin:"2px 0 0",fontSize:12,color:textMute }}>₹{loan.principal.toLocaleString("en-IN")} · {loan.rate}% · {loan.tenure}mo</p>
                </div>
                <div style={{ textAlign:"right" }}>
                  <p className={mny} style={{ margin:0,fontSize:20,fontWeight:800,color:safeAccent,fontFamily:"monospace" }}>₹{loan.emi.toLocaleString("en-IN")}<span style={{ fontSize:11,color:textMute,fontWeight:400 }}>/mo</span></p>
                  {paidThisMonth && !behind && <span style={{ fontSize:11,color:"#16a34a",fontWeight:600 }}>✓ Paid this month</span>}
                  {behind && <span style={{ fontSize:11,color:"#dc2626",fontWeight:700,display:"block" }}>{dueLabel} EMI unpaid</span>}
                  {fullyPaid && <span style={{ fontSize:11,color:"#16a34a",fontWeight:700,display:"block" }}>Fully repaid</span>}
                </div>
              </div>
              <div style={{ marginBottom:8 }}>
                <div style={{ display:"flex",justifyContent:"space-between",fontSize:11,color:textMute,marginBottom:4 }}>
                  <span>{paidCount} paid</span><span>{remaining} remaining</span>
                </div>
                <div style={{ height:6,borderRadius:99,background:dark?tn("#1f2937"):"#f3f4f6",overflow:"hidden" }}>
                  <div style={{ height:6,borderRadius:99,width:`${paidPct}%`,background:"linear-gradient(to right,#6366f1,#8b5cf6)",transition:"width 0.5s" }}/>
                </div>
                <p className={mny} style={{ margin:"3px 0 0",fontSize:11,color:textMute }}>{paidPct}% complete · ₹{Math.round(loan.emi*remaining).toLocaleString("en-IN")} outstanding</p>
              </div>
              <div style={{ display:"flex",gap:6,flexWrap:"wrap" }}>
                {canPay && <button onClick={() => payEmi(loan)} style={{ ...btnPrimary,fontSize:12,padding:"6px 14px",background:behind?"#dc2626":"#16a34a" }}>{behind ? `Pay ${dueLabel} EMI` : `Pay ₹${loan.emi.toLocaleString("en-IN")} Now`}</button>}
                {canPay && onMarkPaid && <button onClick={() => onMarkPaid(loan.id)} style={{ ...btnSecondary,fontSize:12,padding:"6px 12px" }} title="Record an EMI you already paid outside the app" aria-label="Record an EMI you already paid outside the app">Already paid</button>}
                <button onClick={() => { setExpandedId(isExpanded?null:loan.id); setPrepay(""); }} style={{ ...btnSecondary,fontSize:12,padding:"6px 12px" }}>{isExpanded?"Hide":"View"} Schedule</button>
                <button onClick={() => editEmi(loan)} style={btnDanger} aria-label="Edit"><EditIcon/></button>
                <button onClick={() => deleteEmi(loan.id)} style={btnDanger} aria-label="Delete"><TrashIcon/></button>
              </div>
            </div>
            {isExpanded && (
              <div style={{ borderTop:`1px solid ${border}`,overflowX:"auto" }}>
                {(() => {
                  const imp = isValidAmount(prepay) ? prepaymentImpact(loan, Number(prepay)) : null;
                  return (
                    <div style={{ padding:"12px 16px",borderBottom:`1px solid ${border}`,background:dark?tn("#111827"):"#f8fafc" }}>
                      <p style={{ margin:"0 0 6px",fontSize:12,fontWeight:700,color:textMain }}>Prepayment calculator</p>
                      <input type="number" inputMode="decimal" value={prepay} onChange={e => setPrepay(e.target.value)} placeholder="Lump sum to prepay ₹" style={{ ...inputStyle,marginBottom:6 }}/>
                      {imp ? (
                        <div className={mny} style={{ fontSize:12,color:textMute,lineHeight:1.7 }}>
                          <div>Outstanding principal: <strong style={{ color:textMain }}>₹{imp.outstanding.toLocaleString("en-IN")}</strong> · {imp.remaining} EMIs left</div>
                          <div>Keep the EMI → finish <strong style={{ color:"#16a34a" }}>{imp.monthsSaved} month{imp.monthsSaved===1?"":"s"} sooner</strong>, saving about <strong style={{ color:"#16a34a" }}>₹{imp.interestSaved.toLocaleString("en-IN")}</strong> interest</div>
                          {imp.newEmi > 0 && <div>Keep the tenure → EMI drops to <strong style={{ color:textMain }}>₹{imp.newEmi.toLocaleString("en-IN")}</strong> (from ₹{loan.emi.toLocaleString("en-IN")})</div>}
                          {imp.prepay < Number(prepay) && <div style={{ color:"#f59e0b" }}>Capped at the outstanding principal.</div>}
                        </div>
                      ) : (
                        <p className={mny} style={{ margin:0,fontSize:12,color:textMute }}>Outstanding principal: ₹{emiOutstanding(loan).toLocaleString("en-IN")} · enter an amount to see the savings.</p>
                      )}
                    </div>
                  );
                })()}
                <table style={{ width:"100%",borderCollapse:"collapse",fontSize:12 }}>
                  <thead>
                    <tr style={{ background:dark?tn("#1f2937"):"#f8fafc" }}>
                      {["Mo","EMI","Principal","Interest","Balance"].map(h => (
                        <th key={h} style={{ padding:"6px 10px",textAlign:"right",fontWeight:600,color:textMute,whiteSpace:"nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {amortization.slice(0,24).map(row => {
                      const mKey = new Date(loan.startDate + "T00:00:00");
                      mKey.setMonth(mKey.getMonth() + row.month - 1);
                      // FIX: was toISOString().slice(0,7), which shifts to UTC
                      // and lands day-1 dates in the previous month for IST.
                      const mk = ym(mKey);
                      const paid = (loan.paidMonths||[]).includes(mk);
                      return (
                        <tr key={row.month} style={{ borderTop:`1px solid ${border}`,background:paid?(dark?"rgba(22,163,74,0.08)":"rgba(22,163,74,0.05)"):"transparent" }}>
                          <td style={{ padding:"5px 10px",color:paid?"#16a34a":textMute,fontWeight:paid?700:400 }}>{row.month}{paid?" ✓":""}</td>
                          <td style={{ padding:"5px 10px",textAlign:"right",fontFamily:"monospace",color:textMain }}>₹{row.emi.toLocaleString("en-IN")}</td>
                          <td style={{ padding:"5px 10px",textAlign:"right",fontFamily:"monospace",color:safeAccent }}>₹{row.principal.toLocaleString("en-IN")}</td>
                          <td style={{ padding:"5px 10px",textAlign:"right",fontFamily:"monospace",color:"#ef4444" }}>₹{row.interest.toLocaleString("en-IN")}</td>
                          <td style={{ padding:"5px 10px",textAlign:"right",fontFamily:"monospace",color:textMute }}>₹{row.balance.toLocaleString("en-IN")}</td>
                        </tr>
                      );
                    })}
                    {amortization.length>24 && <tr><td colSpan={5} style={{ padding:"6px 10px",textAlign:"center",color:textMute,fontSize:11 }}>Showing first 24 of {amortization.length} months</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// MONTHLY REPORT
// ════════════════════════════════════════════════════════════════════════════
// Collapsible summary for the month picked in the Expenses tab: income that
// actually came in, spend (budget-excluded categories left out), what's left,
// change vs the previous month, top categories, top notes, and a CSV export.
function MonthlyReport({ month, expenses, pot, banks, cards, excludedCats, getCatAccent, getCatStyle, open, setOpen,
  dark, cardBg, border, textMain, textMute, isRetro, mny, showToast, accent }) {
  const { border: cardBorder, shadow: cardShadow, radius: R_card } = cardChrome(isRetro, border);

  const data = useMemo(() => {
    if (!month || month === "all") return null;
    const [y, m] = month.split("-").map(Number);
    const prevKey = ym(new Date(y, m - 2, 1));
    const inMonth = expenses.filter(e => e.date.startsWith(month));
    const counted = inMonth.filter(e => !excludedCats.includes(e.category));
    const spent = counted.reduce((s, e) => s + e.amount, 0);
    const prevSpent = expenses
      .filter(e => e.date.startsWith(prevKey) && !excludedCats.includes(e.category))
      .reduce((s, e) => s + e.amount, 0);
    // Income actually received that month: incomes credited for it + extras dated in it.
    const incomeReceived =
      (pot.incomes || []).filter(i => (i.creditedMonths || []).includes(month)).reduce((s, i) => s + (Number(i.amount) || 0), 0) +
      (pot.extras || []).filter(x => x.date.startsWith(month)).reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const byCat = {};
    counted.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + e.amount; });
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const byNote = {};
    counted.forEach(e => {
      const label = (e.note || "").trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (!byNote[key]) byNote[key] = { label, total: 0, count: 0 };
      byNote[key].total += e.amount; byNote[key].count += 1;
    });
    const notes = Object.values(byNote).sort((a, b) => b.total - a.total).slice(0, 5);
    const biggest = counted.reduce((b, e) => (!b || e.amount > b.amount ? e : b), null);
    // Daily totals for the calendar.
    const dim = new Date(y, m, 0).getDate();
    const daily = Array(dim).fill(0);
    counted.forEach(e => { const d = Number(e.date.slice(8, 10)); if (d >= 1 && d <= dim) daily[d - 1] += e.amount; });
    const dailyMax = Math.max(1, ...daily);
    const firstDow = new Date(y, m - 1, 1).getDay();
    // Six-month trend for this month's top 3 categories.
    const trendKeys = Array.from({ length: 6 }, (_, i) => ym(new Date(y, m - 1 - (5 - i), 1)));
    const trendCats = cats.slice(0, 3).map(c => c[0]);
    const trendValues = {};
    trendCats.forEach(c => { trendValues[c] = trendKeys.map(k => expenses.filter(e => e.category === c && e.date.startsWith(k)).reduce((s, e) => s + e.amount, 0)); });
    const trend = { cats: trendCats, labels: trendKeys.map(k => MONTH_LABELS[Number(k.slice(5, 7)) - 1]), values: trendValues };
    return { y, m, spent, prevSpent, incomeReceived, cats, notes, biggest, inMonth, count: counted.length, daily, dailyMax, firstDow, trend };
  }, [month, expenses, pot.incomes, pot.extras, excludedCats]);

  if (!data) return null;
  const label = `${MONTH_LABELS[data.m - 1]} ${data.y}`;
  const change = data.prevSpent > 0 ? Math.round(((data.spent - data.prevSpent) / data.prevSpent) * 100) : null;
  const left = data.incomeReceived - data.spent;
  const maxCat = data.cats.length ? data.cats[0][1] : 1;

  function payLabel(src) {
    if (src === "cash") return "Cash";
    if (isCardSource(src)) return (cards || []).find(c => `card:${c.id}` === src)?.name || "Card";
    return (banks || []).find(b => `bank:${b.id}` === src)?.name || "Bank";
  }
  function exportCsv() {
    // Leading = + - @ would be run as a formula by Excel/Sheets.
    const esc = v => {
      let s = String(v ?? "");
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [["Date", "Category", "Amount (INR)", "Note", "Paid from", "Trip", "Foreign currency", "Foreign amount"]];
    [...data.inMonth].sort((a, b) => a.date.localeCompare(b.date)).forEach(e => rows.push([
      e.date, e.category, e.amount, e.note || "", payLabel(e.paySource), e.trip || "", e.fxCurrency || "", e.fxCurrency ? e.fxAmount : "",
    ]));
    try {
      const csv = "\uFEFF" + rows.map(r => r.map(esc).join(",")).join("\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url; a.download = `myspendr-${month}.csv`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("CSV downloaded!");
    } catch (e) {
      showToast("Couldn't create the CSV.");
    }
  }

  const tile = { background: isRetro ? cardBg : (dark ? tn("#1f2937") : "#f8fafc"), border: isRetro ? cardBorder : "none", borderRadius: isRetro ? 0 : 10, padding: "8px 10px", minWidth: 0 };

  return (
    <div style={{ marginBottom: 12 }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", background: cardBg, border: cardBorder, borderRadius: R_card === 0 ? 0 : (open ? "16px 16px 0 0" : 16), boxShadow: open ? "none" : cardShadow, padding: "10px 14px", cursor: "pointer" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: textMain }}>{label} report</span>
        <div style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }}><ChevDown color={textMute} /></div>
      </button>
      {open && (
        <div style={{ background: cardBg, border: cardBorder, borderTop: "none", borderRadius: R_card === 0 ? 0 : "0 0 16px 16px", padding: "12px 14px 14px", boxShadow: cardShadow }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 10 }}>
            <div style={tile}>
              <p style={{ margin: 0, fontSize: 10, color: textMute }}>Income in</p>
              <p className={mny} style={{ margin: "2px 0 0", fontSize: 15, fontWeight: 800, fontFamily: "'DM Mono',monospace", color: "#16a34a" }}>₹{data.incomeReceived.toLocaleString("en-IN")}</p>
            </div>
            <div style={tile}>
              <p style={{ margin: 0, fontSize: 10, color: textMute }}>Spent</p>
              <p style={{ margin: "2px 0 0", fontSize: 15, fontWeight: 800, fontFamily: "'DM Mono',monospace", color: "#ef4444" }}>₹{data.spent.toLocaleString("en-IN")}</p>
            </div>
            <div style={tile}>
              <p style={{ margin: 0, fontSize: 10, color: textMute }}>Left over</p>
              <p style={{ margin: "2px 0 0", fontSize: 15, fontWeight: 800, fontFamily: "'DM Mono',monospace", color: left >= 0 ? textMain : "#ef4444" }}>{left < 0 ? "-" : ""}₹{Math.abs(left).toLocaleString("en-IN")}</p>
            </div>
          </div>
          <p style={{ margin: "0 0 12px", fontSize: 11, color: textMute }}>
            {data.count} expense{data.count !== 1 ? "s" : ""}
            {change !== null && <> · <span style={{ fontWeight: 700, color: change > 0 ? "#ef4444" : "#16a34a" }}>{change > 0 ? "+" : ""}{change}%</span> vs {MONTH_LABELS[(data.m + 10) % 12]}</>}
            {excludedCats.length > 0 && <> · excludes {excludedCats.join(", ")}</>}
          </p>

          {data.cats.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: textMute }}>Top categories</p>
              {data.cats.map(([name, total]) => (
                <div key={name} style={{ marginBottom: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
                    <span style={{ ...getCatStyle(name), padding: "1px 8px", borderRadius: 99, fontSize: 11, fontWeight: 600 }}>{name}</span>
                    <span style={{ fontWeight: 700, color: textMain, fontFamily: "'DM Mono',monospace" }}>₹{total.toLocaleString("en-IN")} <span style={{ color: textMute, fontWeight: 500 }}>· {data.spent > 0 ? Math.round((total / data.spent) * 100) : 0}%</span></span>
                  </div>
                  <div style={{ height: 5, borderRadius: 99, background: dark ? tn("#1f2937") : "#f3f4f6", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${Math.round((total / maxCat) * 100)}%`, background: getCatAccent(name) }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {data.notes.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: textMute }}>Top places / notes</p>
              {data.notes.map(n => (
                <div key={n.label} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "3px 0", gap: 8 }}>
                  <span style={{ color: textMain, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.label} <span style={{ color: textMute }}>×{n.count}</span></span>
                  <span style={{ fontWeight: 700, color: textMain, fontFamily: "'DM Mono',monospace", flexShrink: 0 }}>₹{n.total.toLocaleString("en-IN")}</span>
                </div>
              ))}
            </div>
          )}

          <div style={{ marginBottom: 12 }}>
            <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: textMute }}>Daily spending</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 3 }}>
              {["S","M","T","W","T","F","S"].map((d, i) => <span key={"h" + i} style={{ fontSize: 10, color: textMute, textAlign: "center" }}>{d}</span>)}
              {Array.from({ length: data.firstDow }, (_, i) => <span key={"b" + i}/>)}
              {data.daily.map((v, i) => {
                const lvl = v <= 0 ? 0 : Math.ceil((v / data.dailyMax) * 4);
                return (
                  <div key={i} title={`${i + 1} ${MONTH_LABELS[data.m - 1]}: ₹${v.toLocaleString("en-IN")}`}
                    style={{ aspectRatio: "1 / 1", borderRadius: isRetro ? 0 : 4, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10,
                      background: lvl === 0 ? (dark ? tn("#1f2937") : "#f3f4f6") : accent, opacity: lvl === 0 ? 1 : 0.3 + lvl * 0.175,
                      color: lvl >= 3 ? "#fff" : textMute }}>{i + 1}</div>
                );
              })}
            </div>
          </div>

          {data.trend.cats.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: textMute }}>6-month trend</p>
              {data.trend.cats.map(cat => {
                const vals = data.trend.values[cat]; const mx = Math.max(1, ...vals);
                return (
                  <div key={cat} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                    <span style={{ width: 84, fontSize: 11, color: textMain, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cat}</span>
                    <div style={{ flex: 1, display: "flex", alignItems: "flex-end", gap: 3, height: 28 }}>
                      {vals.map((v, i) => (
                        <div key={i} title={`${data.trend.labels[i]}: ₹${v.toLocaleString("en-IN")}`}
                          style={{ flex: 1, height: `${Math.max(6, Math.round((v / mx) * 100))}%`, background: getCatAccent(cat), opacity: i === vals.length - 1 ? 1 : 0.45, borderRadius: isRetro ? 0 : 2 }}/>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div style={{ display: "flex", gap: 3, marginLeft: 92 }}>
                {data.trend.labels.map((l, i) => <span key={i} style={{ flex: 1, fontSize: 10, color: textMute, textAlign: "center" }}>{l}</span>)}
              </div>
            </div>
          )}

          {data.biggest && (
            <p style={{ margin: "0 0 12px", fontSize: 12, color: textMute }}>
              Biggest spend: <strong style={{ color: textMain }}>₹{data.biggest.amount.toLocaleString("en-IN")}</strong> · {data.biggest.category}{data.biggest.note ? ` · ${data.biggest.note}` : ""} · {formatDate(data.biggest.date)}
            </p>
          )}

          <button onClick={exportCsv} disabled={data.inMonth.length === 0}
            style={{ width: "100%", padding: "9px 12px", borderRadius: isRetro ? 0 : 10, border: cardBorder, background: "none", cursor: data.inMonth.length ? "pointer" : "default", color: data.inMonth.length ? textMain : textMute, fontSize: 13, fontWeight: 600 }}>
            ⬇ Export {label} as CSV
          </button>
        </div>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// 2.0 "BLACK CARD" THEME
// ════════════════════════════════════════════════════════════════════════════
// Dark-first palette with a light variant. 1.0 Classic and Retro stay
// available as app styles in Settings.
const LUXE = {
  dark:  { bg:"#0A0A0B", cardBg:"#141416", border:"#26262A", textMain:"#F5F5F7", textMute:"#9A9AA3", inputBg:"#1C1C1F", inputBorder:"#2E2E33", subbg:"#1C1C1F", accent:"#6EE7B7", nav:"rgba(10,10,11,0.94)" },
  light: { bg:"#F4F4F6", cardBg:"#FFFFFF", border:"#E6E6EA", textMain:"#0A0A0B", textMute:"#5E5E66", inputBg:"#FFFFFF", inputBorder:"#DCDCE1", subbg:"#F0F0F3", accent:"#0B7A55", nav:"rgba(255,255,255,0.94)" },
};
// Readable text for anything drawn on the accent: dark ink on light accents
// (2.0's mint, 1.0's dark-mode sky blue), white on deep ones.
// While 2.0 is active, 1.0's slate/navy dark tones that are hard-coded
// around the app render as 2.0's neutral blacks instead. App sets the flag at
// the top of each render (parents render before children, so the whole tree
// sees the same value). 1.0 Classic and Retro are untouched.
const THEME_RUNTIME = { luxe: false };
const LUXE_TONE = { "#030712":"#0A0A0B", "#0f172a":"#0A0A0B", "#111827":"#141416", "#0a1628":"#141416", "#1f2937":"#1C1C1F", "#1e293b":"#26262A", "#1e3a5f":"#26262A", "#374151":"#2E2E33" };
function tn(c) { return THEME_RUNTIME.luxe ? (LUXE_TONE[c] || c) : c; }
function onAccent(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return "#FFFFFF";
  const n = parseInt(m[1], 16);
  const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? "#0A0A0B" : "#FFFFFF";
}

// Line icons for the common categories (Recent card tiles).
const CAT_GLYPHS = {
  food:          "M7 3v8a2 2 0 0 0 2 2v8M7 3v5M11 3v8a2 2 0 0 1-2 2M17 3c-1.7 1.3-2.5 3.3-2.5 6s.8 4 2.5 4v8",
  groceries:     "M5 8h14l-1.5 11a2 2 0 0 1-2 1.7h-7a2 2 0 0 1-2-1.7zM9 8V6a3 3 0 0 1 6 0v2",
  travel:        "M5 17h14M6 17l1.5-6h9l1.5 6M7 17v2M17 17v2M8.5 11 10 7h4l1.5 4",
  shopping:      "M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0",
  bills:         "M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4",
  entertainment: "M4 5h16v14H4zM4 9h16M8 5v4M12 5v4M16 5v4",
  health:        "M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z",
  others:        "M5 12h.01M12 12h.01M19 12h.01",
  rent:          "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  education:     "M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5",
  gifts:         "M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8S10 3 7.5 4.5 9 8 12 8zm0 0s2-5 4.5-3.5S15 8 12 8z",
  fuel:          "M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M4 10h11M15 8l3 3v7a1.5 1.5 0 0 0 3 0V9l-3-3",
  transport:     "M6 4h12a2 2 0 0 1 2 2v10H4V6a2 2 0 0 1 2-2zM4 11h16M7 16v3M17 16v3M8 14h.01M16 14h.01",
  phone:         "M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2",
  family:        "M9 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 21a6 6 0 0 1 12 0M17 11a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM15 21a5 5 0 0 1 7-4.6",
  pets:          "M12 20c-3 0-5-1.5-5-4s2.5-4 5-4 5 1.5 5 4-2 4-5 4zM5 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM15 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  investment:    "M22 7l-8.5 8.5-5-5L2 17M16 7h6v6",
};
const CAT_ICON_CHOICES = ["food","groceries","travel","transport","fuel","shopping","bills","rent","phone","entertainment","health","education","gifts","family","pets","investment","others"];
// Picks a glyph for a category: its chosen icon, else a guess from its name.
const CAT_ICON_HINTS = [
  [/food|eat|dining|restaurant|swiggy|zomato|lunch|dinner|cafe|coffee/i, "food"],
  [/grocer|kirana|vegetable|market|mart/i, "groceries"], [/travel|trip|flight|hotel|holiday/i, "travel"],
  [/uber|ola|cab|auto|metro|bus|train|transport|commute/i, "transport"], [/fuel|petrol|diesel|gas/i, "fuel"],
  [/shop|cloth|amazon|flipkart|myntra/i, "shopping"], [/bill|electric|water|internet|wifi|utilit|emi|loan/i, "bills"],
  [/rent|house|home/i, "rent"], [/phone|mobile|recharge/i, "phone"], [/movie|entertain|fun|netflix|ott|game/i, "entertainment"],
  [/health|medic|doctor|pharma|gym|fitness/i, "health"], [/educat|school|college|course|book|tuition/i, "education"],
  [/gift|donat|charity/i, "gifts"], [/family|kids|child|parent/i, "family"], [/pet|dog|cat\b/i, "pets"],
  [/invest|sip|mutual|stock|saving/i, "investment"],
];
function catGlyph(cat) {
  const name = String(cat && cat.name || cat || "");
  if (cat && cat.icon && CAT_GLYPHS[cat.icon]) return CAT_GLYPHS[cat.icon];
  const direct = CAT_GLYPHS[name.toLowerCase()];
  if (direct) return direct;
  const hit = CAT_ICON_HINTS.find(([re]) => re.test(name));
  return CAT_GLYPHS[hit ? hit[1] : "others"];
}
function Glyph({ d, color = "currentColor", size = 18, width = 1.8 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><path d={d}/></svg>;
}
const ICON_PATHS = {
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  hand: "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 0 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5",
  chev: "M9 18l6-6-6-6", down: "M6 9l6 6 6-6", check: "M20 6 9 17l-5-5", plus: "M12 5v14M5 12h14",
  card: "M2 5h20v14H2zM2 10h20M6 15h4", wallet: "M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4",
  trend: "M22 7l-8.5 8.5-5-5L2 17M16 7h6v6", download: "M12 3v12M7 10l5 5 5-5M5 21h14",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2", shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  plane: "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z",
  file: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  leaf: "M11 20A7 7 0 0 1 4 13c0-5 4-9 16-9 0 12-4 16-9 16zM4 21c3-6 7-9 12-11",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  flame: "M12 22a7 7 0 0 0 7-7c0-4-3-6-4-9-1 2-2 3-3 3 0-2-1-4-2-5-1 4-5 6-5 11a7 7 0 0 0 7 7z",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  bank: "M3 21h18M5 21V10M19 21V10M9 21v-7M15 21v-7M2 10l10-6 10 6",
  palette: "M12 22a10 10 0 1 1 10-10c0 3-2 4-4 4h-2a2 2 0 0 0-1 3.7A2 2 0 0 1 12 22zM7.5 10.5h.01M12 7.5h.01M16.5 10.5h.01",
  bell: "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  refund: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  key: "M15 7a4 4 0 1 1-3.9 5H9v2H7v2H4v-3l6.1-6.1A4 4 0 0 1 15 7zM16 8h.01",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  chart: "M3 3v18h18M7 15l4-4 3 3 6-6",
  cal: "M3 4h18v17H3zM16 2v4M8 2v4M3 10h18",
  bulb: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z",
  moon: "M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z",
};
// A quiet icon tile for empty states and headers (replaces big emoji).
function IconTile({ d, size = 48, color = "currentColor", tint = "rgba(127,127,127,0.12)", round = 14 }) {
  return <span aria-hidden="true" style={{ display:"inline-flex",width:size,height:size,borderRadius:round,background:tint,alignItems:"center",justifyContent:"center",color,flexShrink:0 }}><Glyph d={d} size={Math.round(size * 0.46)}/></span>;
}

// ── Net worth tiers ────────────────────────────────────────────────────────
// Bronze below ₹1 lakh, Silver from ₹1 lakh, Gold from ₹10 lakh. Each tier
// has its own card finish and its own accent for the 2.0 style (a deeper
// shade in light mode so text on it stays readable).
const TIER_SILVER_AT = 100000;
const TIER_GOLD_AT = 1000000;
const TIER_ORDER = ["bronze", "silver", "gold"];
const TIERS = {
  bronze: { name:"Bronze", card:"linear-gradient(125deg,#EBC09A 0%,#B97C4E 38%,#E0AD82 62%,#99603A 100%)", ink:"#2B1608", sub:"#5A3418", accentDark:"#D9A273", accentLight:"#8A5428" },
  silver: { name:"Silver", card:"linear-gradient(125deg,#EDEDF0 0%,#B9BAC0 38%,#E4E5E9 62%,#A3A4AA 100%)", ink:"#0A0A0B", sub:"#3A3A40", accentDark:"#D4D7DD", accentLight:"#5B626C" },
  gold:   { name:"Gold",   card:"linear-gradient(125deg,#F7E6A8 0%,#D4AF37 38%,#F2DA8A 62%,#B08A1E 100%)", ink:"#231A02", sub:"#5A4608", accentDark:"#E5C35C", accentLight:"#8A6A12" },
};
function tierFor(nw) { return nw >= TIER_GOLD_AT ? "gold" : nw >= TIER_SILVER_AT ? "silver" : "bronze"; }
// Moving up happens the moment a line is crossed. Moving down waits until net
// worth is 2% under the line, so a balance hovering right at ₹1 lakh doesn't
// flip tiers (and nag) every time a small expense is logged.
function nextTier(prev, nw) {
  const raw = tierFor(nw);
  if (!prev || TIER_ORDER.indexOf(raw) >= TIER_ORDER.indexOf(prev)) return raw;
  const line = prev === "gold" ? TIER_GOLD_AT : TIER_SILVER_AT;
  return nw >= line * 0.98 ? prev : raw;
}
function tierLine(tier) { return tier === "gold" ? TIER_GOLD_AT : tier === "silver" ? TIER_SILVER_AT : 0; }
function lakhs(n) { const v = n / 100000; return `₹${Number.isInteger(v) ? v : v.toFixed(1)} lakh`; }
function TierMedal({ tier, size = 44 }) {
  const t = TIERS[tier];
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 44 44" style={{ flexShrink:0 }}>
      <circle cx="22" cy="22" r="20" fill={t.ink} opacity="0.12"/>
      <circle cx="22" cy="22" r="15" fill="none" stroke={t.ink} strokeWidth="1.6" opacity="0.55"/>
      <path d="M22 13.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" fill={t.ink}/>
    </svg>
  );
}

// ── Swipeable account stack (Home, 2.0) ────────────────────────────────────
// One card per money source: net worth first, then every bank account, every
// credit card, cash and savings, and an "add" card at the end. Snaps card to
// card on swipe; dots show (and jump to) the position.
// Card colours. An account with no colour chosen gets one from its name: the
// bank's familiar shade, or black/graphite for premium card names. It's only
// a starting point; the account's edit form can change it.
const CARD_FINISHES = {
  navy:     { name:"Navy",      bg:"linear-gradient(125deg,#1F3B70 0%,#0F1E3D 55%,#1A3363 100%)", border:"#2D4C85", sub:"#B7C6E6", ink:"#F1F5FF" },
  royal:    { name:"Royal blue",bg:"linear-gradient(125deg,#1E56B8 0%,#0E2D66 55%,#1A4BA0 100%)", border:"#2F68C8", sub:"#C5D6F5", ink:"#F2F6FF" },
  maroon:   { name:"Maroon",    bg:"linear-gradient(125deg,#7A2E1E 0%,#3D1610 55%,#6A2A1C 100%)", border:"#8E4434", sub:"#F0C3B6", ink:"#FFF3EF" },
  wine:     { name:"Wine",      bg:"linear-gradient(125deg,#8E1B2C 0%,#4A0B16 55%,#7C1726 100%)", border:"#A42E40", sub:"#F2C2CA", ink:"#FFF1F3" },
  burgundy: { name:"Burgundy",  bg:"linear-gradient(125deg,#6E1A3A 0%,#36091B 55%,#5E1632 100%)", border:"#842A4C", sub:"#EDBFD0", ink:"#FFF0F5" },
  red:      { name:"Red",       bg:"linear-gradient(125deg,#B3262E 0%,#5C0F14 55%,#9E2028 100%)", border:"#C23A42", sub:"#F6C6C8", ink:"#FFF2F2" },
  plum:     { name:"Plum",      bg:"linear-gradient(125deg,#4A2C6E 0%,#24143A 55%,#3A2358 100%)", border:"#5A3E80", sub:"#D6C8F0", ink:"#F5F0FF" },
  emerald:  { name:"Emerald",   bg:"linear-gradient(125deg,#14553F 0%,#082A1F 55%,#124A37 100%)", border:"#23694F", sub:"#B4E3CF", ink:"#F0FFF8" },
  teal:     { name:"Teal",      bg:"linear-gradient(125deg,#11525C 0%,#082A30 55%,#0F4750 100%)", border:"#21666F", sub:"#B3DDE2", ink:"#F0FDFF" },
  copper:   { name:"Copper",    bg:"linear-gradient(125deg,#8A5230 0%,#4A2A16 55%,#7A4828 100%)", border:"#9C6440", sub:"#F2D2B8", ink:"#FFF6EF" },
  graphite: { name:"Graphite",  bg:"linear-gradient(125deg,#3A3A40 0%,#18181B 55%,#2C2C31 100%)", border:"#4A4A52", sub:"#C9C9CF", ink:"#F5F5F7" },
  black:    { name:"Black",     bg:"linear-gradient(125deg,#1A1A1C 0%,#050506 55%,#141416 100%)", border:"#2A2A2E", sub:"#A9A9B0", ink:"#F5F5F7" },
  rosegold: { name:"Rose gold", bg:"linear-gradient(125deg,#E8B8A8 0%,#B98272 50%,#E0A898 100%)", border:"#C9958A", sub:"#5A3329", ink:"#2A1712" },
  ice:      { name:"Ice",       bg:"linear-gradient(125deg,#E6EEF6 0%,#B8C8D8 50%,#DCE6F0 100%)", border:"#A8B8C8", sub:"#34465A", ink:"#18232F" },
};
const CARD_FINISH_KEYS = Object.keys(CARD_FINISHES);
const PREMIUM_HINTS = [
  [/magnus|atlas|marquee|reserve|ultimate|metal/i, "graphite"],
  [/regalia|infinia|diners\s*black|sapphiro|emeralde|wealth|select|signature|privilege|black|imperia|burgundy private|premier|elite/i, "black"],
];
const BANK_HINTS = [
  [/\bsbi\b|state bank/i, "royal"], [/hdfc/i, "navy"], [/icici/i, "maroon"], [/axis/i, "burgundy"], [/kotak|811/i, "red"],
  [/idfc/i, "wine"], [/indusind/i, "wine"], [/\byes\b/i, "royal"], [/\bpnb\b|punjab national/i, "maroon"], [/baroda|\bbob\b/i, "copper"],
  [/canara/i, "teal"], [/union/i, "red"], [/\bau\b|au small/i, "copper"], [/federal/i, "navy"], [/\brbl\b/i, "navy"], [/hsbc/i, "red"],
  [/standard chartered|\bsc\b/i, "teal"], [/citi/i, "royal"], [/amex|american express/i, "teal"], [/\bfi\b|jupiter|niyo/i, "plum"],
  [/paytm/i, "royal"], [/onecard|one card/i, "graphite"], [/bandhan/i, "red"], [/indian bank|\bboi\b|bank of india/i, "navy"],
];
function guessFinish(name, kind) {
  const n = String(name || "");
  const prem = PREMIUM_HINTS.find(([re]) => re.test(n));
  if (prem && kind === "credit") return prem[1];
  const bank = BANK_HINTS.find(([re]) => re.test(n));
  if (bank) return bank[1];
  return kind === "credit" ? "plum" : "navy";
}
function finishOf(acc, kind) { return CARD_FINISHES[acc && acc.finish] || CARD_FINISHES[guessFinish(acc && acc.name, kind)]; }
function CardChip({ size = 40 }) {
  const id = useMemo(() => "chip" + Math.random().toString(36).slice(2, 8), []);
  return (
    <svg aria-hidden="true" width={size} height={size * 0.77} viewBox="0 0 44 34" style={{ display:"block",flexShrink:0 }}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F3DB8A"/><stop offset="0.5" stopColor="#C9A24A"/><stop offset="1" stopColor="#E8CD7A"/></linearGradient></defs>
      <rect x="0.5" y="0.5" width="43" height="33" rx="7" fill={`url(#${id})`} stroke="#8C6B22" strokeOpacity="0.5"/>
      <path d="M0.5 11.5h13M0.5 22.5h13M30.5 11.5h13M30.5 22.5h13M13.5 0.5v33M30.5 0.5v33M13.5 17h17" stroke="#8C6B22" strokeOpacity="0.55" fill="none"/>
    </svg>
  );
}
function TapIcon({ color, size = 24 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" style={{ display:"block",flexShrink:0 }}><path d="M7.5 8.5a5 5 0 0 1 0 7"/><path d="M11 6a9 9 0 0 1 0 12"/><path d="M14.5 3.5a13 13 0 0 1 0 17"/></svg>;
}
// Shown in an account's edit form only (not when adding), so the preset stays
// out of the way unless someone wants to change it.
function FinishPicker({ value, onChange, kind, name, textMute }) {
  const current = value || guessFinish(name, kind);
  return (
    <div style={{ margin:"4px 0 10px" }}>
      <p style={{ margin:"0 0 8px",fontSize:11,color:textMute }}>Card colour</p>
      <div style={{ display:"grid",gridTemplateColumns:"repeat(7,minmax(0,1fr))",gap:8 }}>
        {CARD_FINISH_KEYS.map(k => { const f = CARD_FINISHES[k]; const on = current === k; return (
          <button key={k} type="button" onClick={() => onChange(k)} aria-label={f.name} aria-pressed={on} title={f.name}
            style={{ height:30,borderRadius:7,background:f.bg,border:`1px solid ${f.border}`,cursor:"pointer",boxShadow:on ? `0 0 0 2px rgba(0,0,0,0.6), 0 0 0 4px ${f.sub}` : "none",padding:0 }}/>
        ); })}
      </div>
    </div>
  );
}
const BANK_FINISHES = [
  { bg:"linear-gradient(125deg,#2A3756 0%,#141C30 55%,#202B47 100%)", border:"#36446A", sub:"#AEB8D0" },
  { bg:"linear-gradient(125deg,#3B2550 0%,#1E1230 55%,#33204A 100%)", border:"#4E3468", sub:"#CBB8E0" },
  { bg:"linear-gradient(125deg,#1F4650 0%,#0F262C 55%,#1B3E46 100%)", border:"#2C5A66", sub:"#A9D3DC" },
];
function AccountStack({ items, mny, onOpen, textMain, textMute, border, accent, retroInk, retroShadow, masked, onPeek, panel }) {
  // Press and hold a card to see its amounts for a few seconds while they're
  // hidden. A hold doesn't also open the card.
  const holdRef = useRef({ t: null, held: false });
  function holdStart() { if (!masked || !onPeek) return; clearTimeout(holdRef.current.t); holdRef.current.held = false; holdRef.current.t = setTimeout(() => { holdRef.current.held = true; haptic(12); onPeek(); }, 450); }
  function holdEnd() { clearTimeout(holdRef.current.t); }
  const [idx, setIdx] = useState(0);
  const ref = useRef(null);
  const stepOf = el => (el && el.firstElementChild ? el.firstElementChild.offsetWidth + 12 : 1);
  function onScroll(e) {
    const el = e.currentTarget;
    const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollLeft / stepOf(el))));
    if (i !== idx) setIdx(i);
  }
  function go(i) {
    const el = ref.current;
    if (!el) return;
    const reduce = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try { el.scrollTo({ left: i * stepOf(el), behavior: reduce ? "auto" : "smooth" }); } catch { el.scrollLeft = i * stepOf(el); }
  }
  const lab = { margin:0, fontSize:11, fontWeight:600, letterSpacing:"0.2em", textTransform:"uppercase" };
  const big = { margin:"2px 0 0", fontSize:30, fontWeight:600, letterSpacing:"-0.03em", lineHeight:1.1 };
  const chip = <div aria-hidden="true" style={{ width:40,height:30,borderRadius:6,background:"linear-gradient(135deg,#D4B15A,#9C7A2E)",flexShrink:0 }}/>;
  const icon = (d, color) => <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}><path d={d}/></svg>;
  const fmt = n => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

  const peekChip = (ink, tint) => (
    <span style={{ display:"flex",alignItems:"center",gap:6,fontSize:12,fontWeight:600,background:tint,borderRadius:99,padding:"6px 11px",color:ink }}>
      <Glyph d={ICON_PATHS.hand} color={ink} size={14}/>Hold to reveal
    </span>
  );
  function face(it) {
    if (it.kind === "usable") { const t = TIERS[it.tier] || TIERS.silver; return {
      style:{ background:t.card, color:t.ink },
      body:(<>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start" }}>
          <div style={{ minWidth:0 }}>
            <p style={{ ...lab,color:t.sub }}>Usable now</p>
            <p className={mny} style={{ margin:"6px 0 0",fontSize:34,fontWeight:600,letterSpacing:"-0.03em",lineHeight:1 }}>{fmt(it.amount)}</p>
            <p style={{ margin:"7px 0 0",fontSize:12,color:t.sub,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{it.sources}</p>
          </div>
          <span style={{ width:38,height:38,borderRadius:"50%",background:"rgba(10,10,11,0.1)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}>
            <Glyph d={masked ? ICON_PATHS.lock : ICON_PATHS.wallet} color={t.ink} size={17}/>
          </span>
        </div>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:8 }}>
          {masked ? peekChip(t.ink, "rgba(10,10,11,0.1)") : <p className={mny} style={{ margin:0,fontSize:12,color:t.sub }}>Spent today {fmt(it.today)}</p>}
          <p style={{ margin:0,fontSize:11,fontWeight:600,letterSpacing:"0.18em",color:t.sub,textTransform:"uppercase" }}>{t.name}</p>
        </div>
      </>),
    }; }
    if (it.kind === "networth") { const t = TIERS[it.tier] || TIERS.silver; const nextT = TIER_ORDER[TIER_ORDER.indexOf(it.tier) + 1]; return {
      style:{ background:t.card, color:t.ink },
      body:(<>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start" }}>
          <div style={{ minWidth:0 }}>
            <p style={{ ...lab,color:t.sub }}>Net worth · {t.name}</p>
            <p className={mny} style={{ margin:"6px 0 0",fontSize:36,fontWeight:600,letterSpacing:"-0.03em",lineHeight:1 }}>{it.amount < 0 ? "-" : ""}{fmt(Math.abs(it.amount))}</p>
            {nextT && <p className={mny} style={{ margin:"6px 0 0",fontSize:12,fontWeight:500,color:t.sub }}>{fmt(Math.max(0, tierLine(nextT) - it.amount))} to {TIERS[nextT].name}</p>}
          </div>
          <TierMedal tier={it.tier || "silver"} size={40}/>
        </div>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:8 }}>
          <div>
            {masked ? peekChip(t.ink, "rgba(10,10,11,0.1)") : <>
            <p style={{ margin:0,fontSize:11,color:t.sub }}>{it.change != null ? "Since last month" : "Usable now"}</p>
            <p className={mny} style={{ margin:"2px 0 0",fontSize:15,fontWeight:600,color:it.change != null && it.change < 0 ? "#9B1C1C" : "#0B6B47" }}>
              {it.change != null ? `${it.change >= 0 ? "+" : "−"} ${fmt(Math.abs(it.change))}` : fmt(it.usable)}
            </p></>}
          </div>
          <p style={{ margin:0,fontSize:12,fontWeight:600,letterSpacing:"0.18em",color:t.sub,textTransform:"uppercase",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:"55%" }}>{it.name}</p>
        </div>
      </>),
    }; }
    if (it.kind === "bank" || it.kind === "credit") { const f = it.face; const credit = it.kind === "credit";
      const used = credit && it.limit > 0 ? Math.min(100, Math.round((it.amount / it.limit) * 100)) : 0;
      return {
      style:{ background:f.bg, border:`1px solid ${f.border}`, color:f.ink, borderRadius:18, position:"relative", overflow:"hidden" },
      body:(<>
        <span aria-hidden="true" style={{ position:"absolute",right:-60,top:-80,width:220,height:220,borderRadius:"50%",background:"rgba(255,255,255,0.05)",pointerEvents:"none" }}/>
        <span aria-hidden="true" style={{ position:"absolute",right:-20,bottom:-110,width:240,height:240,borderRadius:"50%",background:"rgba(255,255,255,0.035)",pointerEvents:"none" }}/>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8,position:"relative" }}>
          <div style={{ minWidth:0 }}>
            <p style={{ margin:0,fontSize:16,fontWeight:600,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{it.title}</p>
            <p style={{ margin:"2px 0 0",fontSize:11,color:f.sub }}>{credit ? (it.amount > 0 ? `Bill due ${formatDate(it.due)}` : "No dues") : (it.isDefault ? "Default · pays first" : "Bank account")}</p>
          </div>
          <span style={{ fontSize:10,fontWeight:700,letterSpacing:"0.18em",color:f.sub }}>{credit ? "CREDIT" : "DEBIT"}</span>
        </div>
        <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",position:"relative" }}><CardChip size={40}/><TapIcon color={f.sub} size={26}/></div>
        <div style={{ position:"relative" }}>
          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:8 }}>
            <div style={{ minWidth:0 }}>
              <p style={{ margin:0,fontSize:11,color:f.sub }}>{credit ? "Outstanding" : "Balance"}</p>
              <p className={mny} style={{ margin:"3px 0 0",fontSize:20,fontWeight:600,letterSpacing:"-0.01em" }}>{fmt(it.amount)}</p>
            </div>
            <div style={{ textAlign:"right" }}>
              {it.last4 && <p style={{ margin:0,fontSize:12,letterSpacing:"0.16em",color:f.sub }}>•••• {it.last4}</p>}
              {!credit && it.holder && <p style={{ margin:"3px 0 0",fontSize:11,letterSpacing:"0.14em",color:f.sub,textTransform:"uppercase" }}>{it.holder}</p>}
            </div>
          </div>
          {credit && it.limit > 0 && (
            <div style={{ display:"flex",alignItems:"center",gap:8,marginTop:8 }}>
              <span style={{ flex:1,height:4,borderRadius:2,background:"rgba(255,255,255,0.16)",overflow:"hidden" }}><span style={{ display:"block",width:`${used}%`,height:"100%",background:f.sub }}/></span>
              <span style={{ fontSize:10,color:f.sub }}>{used}% of limit used</span>
            </div>
          )}
        </div>
      </>),
    }; }
    if (it.kind === "cash") return {
      style:{ background:"linear-gradient(125deg,#134634 0%,#0A2A20 60%,#165440 100%)", border:"1px solid #1F6049", color:"#F5F5F7" },
      body:(<>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start" }}>
          <div><p style={{ ...lab,color:"#9FE3C6" }}>Cash</p><p style={{ margin:"4px 0 0",fontSize:16,fontWeight:600 }}>In hand</p></div>
          {icon("M2 6h20v12H2zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 12h.01M18 12h.01", "#9FE3C6")}
        </div>
        <div><p style={{ margin:0,fontSize:11,color:"#9FE3C6" }}>Balance</p><p className={mny} style={{ ...big,color:"#6EE7B7" }}>{fmt(it.amount)}</p></div>
        <p className={mny} style={{ margin:0,fontSize:11,color:"#9FE3C6" }}>{it.lastAtm ? `Last ATM withdrawal ${fmt(it.lastAtm.amount)} · ${formatDate(it.lastAtm.date)}` : "Move money from a bank with Transfer"}</p>
      </>),
    };
    if (it.kind === "savings") return {
      style:{ background:"linear-gradient(125deg,#EAD7B4 0%,#C9A66B 45%,#E6CFA2 70%,#B48D52 100%)", color:"#2A2112" },
      body:(<>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start" }}>
          <div><p style={{ ...lab,color:"#5A4520" }}>Savings &amp; investments</p><p style={{ margin:"4px 0 0",fontSize:16,fontWeight:600 }}>Set aside</p></div>
          {icon("M3 21h18M5 21V10M19 21V10M9 21v-7M15 21v-7M2 10l10-6 10 6", "#5A4520")}
        </div>
        <div><p style={{ margin:0,fontSize:11,color:"#5A4520" }}>Total</p><p className={mny} style={big}>{fmt(it.amount)}</p></div>
        <p style={{ margin:0,fontSize:11,fontWeight:500,color:"#4A3818",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>
          {it.goals.length ? it.goals.map(g => `${g.name} ${g.target > 0 ? Math.min(100, Math.round(((Number(g.saved) || 0) / g.target) * 100)) : 0}%`).join(" · ") : "No goals yet — add one in My Pot"}
        </p>
      </>),
    };
    return {
      style:{ background:"transparent", border:`1.5px dashed ${border}`, color:textMain, alignItems:"center", justifyContent:"center", gap:10 },
      body:(<>
        <span style={{ width:48,height:48,borderRadius:"50%",background:"rgba(127,127,127,0.12)",display:"flex",alignItems:"center",justifyContent:"center" }}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg>
        </span>
        <span style={{ fontSize:14,fontWeight:600 }}>Add account or card</span>
        <span style={{ fontSize:11,color:textMute }}>Bank account or credit card</span>
      </>),
    };
  }

  return (
    <div style={{ marginBottom:12 }}>
      <div ref={ref} className="acct-scroll" onScroll={onScroll} tabIndex={0} role="region"
        aria-label="Your accounts and cards. Swipe, or use the arrow keys, to see the next one."
        style={{ display:"flex",gap:12,overflowX:"auto",scrollSnapType:"x mandatory",scrollPaddingLeft:16,margin:"0 -16px",padding:"2px 16px 12px" }}>
        {items.map(it => {
          if (it.kind === "summary") return <SummaryPanel key={it.key} it={it} mny={mny} masked={masked} panel={panel} textMain={textMain} textMute={textMute} border={border} accent={accent}
            retroInk={retroInk} retroShadow={retroShadow} onHoldStart={holdStart} onHoldEnd={holdEnd}/>;
          const f = face(it);
          return (
            <button key={it.key} onClick={() => { if (holdRef.current.held) { holdRef.current.held = false; return; } onOpen(it); }} aria-label={it.aria}
              onPointerDown={holdStart} onPointerUp={holdEnd} onPointerLeave={holdEnd} onPointerCancel={holdEnd} onContextMenu={e => { if (masked) e.preventDefault(); }}
              style={{ flex:"0 0 min(400px, calc(100% - 28px))",scrollSnapAlign:"start",aspectRatio:"85.6 / 54",minHeight:196,maxHeight:250,alignSelf:"center",borderRadius:22,padding:"18px 20px",boxSizing:"border-box",
                display:"flex",flexDirection:"column",justifyContent:"space-between",textAlign:"left",cursor:"pointer",border:"none",
                boxShadow:it.kind === "add" ? "none" : "0 10px 24px rgba(0,0,0,0.35)",fontFamily:"inherit",...f.style,
                // Retro: same faces, with the outlined, hard-shadow look
                ...(retroInk ? { border:`2.5px ${it.kind === "add" ? "dashed" : "solid"} ${retroInk}`, boxShadow:it.kind === "add" ? "none" : `5px 5px 0 0 ${retroShadow || retroInk}` } : {}) }}>
              {f.body}
            </button>
          );
        })}
      </div>
      <div style={{ display:"flex",justifyContent:"center",alignItems:"center",gap:0,marginTop:-6 }}>
        {items.map((it, i) => (
          <button key={it.key} onClick={() => go(i)} aria-label={`Show card ${i + 1} of ${items.length}`} aria-current={i === idx ? "true" : undefined}
            style={{ background:"none",border:"none",padding:"8px 3px",cursor:"pointer",display:"flex",alignItems:"center" }}>
            <span style={{ display:"block",width:i === idx ? 18 : 6,height:6,borderRadius:3,background:i === idx ? (retroInk ? accent : textMain) : textMute,opacity:i === idx ? 1 : 0.45,transition:"width 0.2s" }}/>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Summary panel: what you spent, not a payment card ──────────────────────
function SummaryPanel({ it, mny, masked, panel, textMain, textMute, border, accent, retroInk, retroShadow, onHoldStart, onHoldEnd }) {
  const s = it.data, mode = it.mode;
  const view = mode === "week" ? s.week : mode === "month" ? s.month : s.today;
  const good = panel.dark ? "#6EE7B7" : "#0B7A55", warn = panel.dark ? "#FBBF24" : "#B45309";
  const maxBar = Math.max(1, ...s.bars.map(b => b.v));
  const r = 18, C = 2 * Math.PI * r;
  return (
    <div role="group" aria-label="Spending summary"
      style={{ flex:"0 0 min(400px, calc(100% - 28px))",scrollSnapAlign:"start",borderRadius:retroInk ? 0 : 24,padding:"14px 16px",boxSizing:"border-box",
        background:panel.cardBg,border:retroInk ? `2.5px solid ${retroInk}` : `1px solid ${border}`,boxShadow:retroInk ? `5px 5px 0 0 ${retroShadow || retroInk}` : "none",
        display:"flex",flexDirection:"column",gap:11,color:textMain,textAlign:"left" }}>
      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:8 }}>
        <div role="tablist" aria-label="Period" style={{ display:"flex",gap:2,padding:2,borderRadius:99,background:panel.subbg }}>
          {[["today","Today"],["week","Week"],["month","Month"]].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={mode === k} onClick={() => { haptic(5); it.onMode(k); }}
              style={{ fontSize:11,fontWeight:600,padding:"5px 10px",borderRadius:99,border:"none",cursor:"pointer",fontFamily:"inherit",background:mode === k ? textMain : "transparent",color:mode === k ? panel.cardBg : textMute }}>{l}</button>
          ))}
        </div>
        <div style={{ display:"flex",alignItems:"center",gap:6 }}>
          {it.streak && it.streak.count > 0 && (
            <button onClick={() => { haptic(5); it.streak.open(); }} aria-label={`${it.streak.count}-day logging streak`}
              style={{ display:"flex",alignItems:"center",gap:4,height:24,padding:"0 9px 0 7px",borderRadius:99,background:"rgba(245,163,92,0.14)",border:"none",color:"#F5A35C",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit" }}>
              <Glyph d={ICON_PATHS.flame} size={13} width={2}/>{it.streak.count}
            </button>
          )}
          <span style={{ fontSize:10,fontWeight:700,letterSpacing:"0.16em",padding:"4px 9px",borderRadius:99,background:it.tierCard,color:it.tierInk }}>{it.tierName.toUpperCase()}</span>
        </div>
      </div>
      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ display:"flex",alignItems:"baseline",gap:8,flexWrap:"wrap" }}>
            <p style={{ margin:0,fontSize:32,fontWeight:600,letterSpacing:"-0.03em",lineHeight:1 }}>₹{Math.round(view.spent).toLocaleString("en-IN")}</p>
            {view.ref && <span style={{ fontSize:11,color:textMute }}>{view.ref}</span>}
          </div>
          {view.left != null && (
            <p style={{ margin:"7px 0 0",fontSize:13,fontWeight:600,color:view.left >= 0 ? good : warn }}>
              {view.left >= 0 ? `₹${Math.round(view.left).toLocaleString("en-IN")} left ${view.leftLabel}` : `₹${Math.round(-view.left).toLocaleString("en-IN")} over ${view.overLabel}`}
            </p>
          )}
          {view.top && <span style={{ display:"inline-block",marginTop:8,fontSize:10,fontWeight:600,padding:"3px 8px",borderRadius:99,background:`${view.topColor}22`,color:view.topColor }}>Mostly {view.top}</span>}
        </div>
        <div aria-hidden="true" style={{ display:"flex",gap:5,alignItems:"flex-end" }}>
          {s.bars.map((b, k) => (
            <div key={k} style={{ display:"flex",flexDirection:"column",alignItems:"center",gap:4 }}>
              <span style={{ width:9,height:40,display:"flex",alignItems:"flex-end" }}>
                <span style={{ display:"block",width:9,height:b.future ? 3 : Math.max(3, Math.round(b.v / maxBar * 40)),borderRadius:3,
                  background:b.future ? panel.subbg : b.today ? good : (s.dayShare > 0 && b.v > s.dayShare * 1.5 ? warn : (panel.dark ? "#55555C" : "#B8B8C0")) }}/>
              </span>
              <span style={{ fontSize:9,fontWeight:b.today ? 700 : 400,color:b.today ? textMain : textMute }}>{b.label}</span>
            </div>
          ))}
        </div>
      </div>
      {it.nudge && (
        <div style={{ display:"flex",alignItems:"center",flexWrap:"wrap",gap:"8px 10px",padding:"9px 10px 9px 12px",borderRadius:retroInk ? 0 : 14,background:panel.subbg,border:`1px solid ${border}` }}>
          <div style={{ flex:it.nudge.kind === "yesterday" ? "1 1 100%" : 1,minWidth:0 }}>
            <p style={{ margin:0,fontSize:12,fontWeight:600 }}>{it.nudge.kind === "today" ? "Nothing logged today" : "Yesterday: nothing logged"}</p>
            <p style={{ margin:"1px 0 0",fontSize:11,color:textMute }}>{it.nudge.kind === "today" ? (it.nudge.count > 0 ? `Keeps your ${it.nudge.count}-day streak going` : "Spent nothing? Mark it") : "Fix it and keep your shield"}</p>
          </div>
          {it.nudge.kind === "yesterday" && <button onClick={() => { haptic(6); it.nudge.onAdd(); }} style={{ flex:1,height:32,padding:"0 10px",borderRadius:retroInk ? 0 : 10,background:"none",border:`1px solid ${border}`,color:textMain,fontSize:12,cursor:"pointer",fontFamily:"inherit",whiteSpace:"nowrap" }}>Add spends</button>}
          <button onClick={() => { haptic([10,30,10]); it.nudge.onNoSpend(); }} style={{ flex:it.nudge.kind === "yesterday" ? 1 : "none",height:32,padding:"0 10px",borderRadius:retroInk ? 0 : 10,background:accent,border:"none",color:onAccent(accent),fontSize:12,fontWeight:600,cursor:"pointer",fontFamily:"inherit",whiteSpace:"nowrap" }}>{it.nudge.kind === "today" ? "No-spend day" : "Nothing spent"}</button>
        </div>
      )}
      <div style={{ height:1,background:border }}/>
      <div style={{ display:"flex",alignItems:"center",gap:12 }}
        onPointerDown={onHoldStart} onPointerUp={onHoldEnd} onPointerLeave={onHoldEnd} onPointerCancel={onHoldEnd} onContextMenu={e => { if (masked) e.preventDefault(); }}>
        <svg aria-hidden="true" width="38" height="38" viewBox="0 0 46 46" style={{ flexShrink:0 }}>
          <circle cx="23" cy="23" r={r} fill="none" stroke={panel.subbg} strokeWidth="5"/>
          {s.budget > 0 && <circle cx="23" cy="23" r={r} fill="none" stroke={s.pctBudget > s.pctMonth + 5 ? warn : accent} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(C * Math.min(100, s.pctBudget) / 100).toFixed(1)} ${C.toFixed(1)}`} transform="rotate(-90 23 23)"/>}
          <line x1="23" y1="3" x2="23" y2="10" stroke={textMain} strokeWidth="2" transform={`rotate(${Math.round(s.pctMonth * 3.6)} 23 23)`}/>
        </svg>
        <div style={{ flex:1,minWidth:0 }}>
          <p style={{ margin:0,fontSize:12,fontWeight:600 }}>{s.budget > 0 ? `${s.pctBudget}% of budget` : "No monthly budget set"}</p>
          <p style={{ margin:"1px 0 0",fontSize:11,color:textMute }}>Day {s.day} of {s.dim}{s.budget > 0 ? (s.pctBudget > s.pctMonth + 5 ? " · ahead of pace" : " · on track") : ""}</p>
        </div>
        <div style={{ textAlign:"right" }}>
          <p style={{ margin:0,fontSize:10,fontWeight:600,letterSpacing:"0.12em",color:textMute }}>USABLE{masked ? " · HOLD" : ""}</p>
          <p className={mny} style={{ margin:"2px 0 0",fontSize:14,fontWeight:600 }}>₹{Math.round(s.usable).toLocaleString("en-IN")}</p>
        </div>
      </div>
    </div>
  );
}

// ── Recent card (Home, 2.0) ────────────────────────────────────────────────
function RecentCard({ expenses, today, getCatAccent, sourceName, onSeeAll, onEdit, mny, cardStyle, textMain, textMute, border, retroLine, linkAccent }) {
  const recent = useMemo(() => expenses
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (b.e.date.localeCompare(a.e.date)) || (b.i - a.i))
    .slice(0, 5)
    .map(x => x.e), [expenses]);
  const weekAgo = useMemo(() => { const d = new Date(today + "T00:00:00"); d.setDate(d.getDate() - 6); return ymd(d); }, [today]);
  const weekTotal = useMemo(() => expenses.filter(e => e.date >= weekAgo && e.date <= today).reduce((s, e) => s + e.amount, 0), [expenses, weekAgo, today]);
  const yesterday = useMemo(() => { const d = new Date(today + "T00:00:00"); d.setDate(d.getDate() - 1); return ymd(d); }, [today]);
  const when = d => d === today ? "Today" : d === yesterday ? "Yesterday" : formatDate(d);
  if (recent.length === 0) return null;
  return (
    <div style={{ ...cardStyle,padding:"4px 16px" }}>
      <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 0 6px" }}>
        <div style={{ display:"flex",alignItems:"baseline",gap:8 }}>
          <p style={{ margin:0,fontSize:13,fontWeight:600,color:textMain }}>Recent</p>
          <p style={{ margin:0,fontSize:11,color:textMute }}>₹{weekTotal.toLocaleString("en-IN")} this week</p>
        </div>
        <button onClick={onSeeAll} style={{ display:"flex",alignItems:"center",gap:2,fontSize:12,color:retroLine ? textMain : textMute,fontWeight:retroLine ? 700 : 400,background:"none",border:"none",borderBottom:retroLine ? `2px solid ${linkAccent}` : "none",cursor:"pointer",minHeight:32,padding:0 }}>
          See all<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
      </div>
      {recent.map((e, i) => {
        const c = getCatAccent(e.category);
        const glyph = CAT_GLYPHS[String(e.category).toLowerCase()];
        const src = isCardSource(e.paySource);
        return (
          <div key={e.id}>
            {i > 0 && (retroLine ? <div style={{ borderTop:`1.5px dashed ${textMute}` }}/> : <div style={{ height:1,background:border,marginLeft:54,opacity:0.7 }}/>)}
            <button onClick={() => onEdit(e)} aria-label={`Edit ${e.note || e.category}, ₹${e.amount}`}
              style={{ width:"100%",display:"flex",alignItems:"center",gap:12,padding:"9px 0",background:"none",border:"none",cursor:"pointer",textAlign:"left",color:textMain,fontFamily:"inherit" }}>
              <span style={{ width:42,height:42,borderRadius:13,background:retroLine ? c : `${c}1F`,border:retroLine ? `2px solid ${retroLine}` : `1px solid ${c}3D`,boxSizing:"border-box",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,color:retroLine ? onAccent(c) : c,fontSize:14,fontWeight:700 }}>
                {glyph
                  ? <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={retroLine ? onAccent(c) : c} strokeWidth={retroLine ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round"><path d={glyph}/></svg>
                  : String(e.category).slice(0, 1).toUpperCase()}
              </span>
              <span style={{ flex:1,minWidth:0 }}>
                <span style={{ display:"block",fontSize:14,fontWeight:500,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{e.note || e.category}</span>
                <span style={{ display:"flex",alignItems:"center",gap:6,marginTop:4,minWidth:0 }}>
                  <span style={{ display:"flex",alignItems:"center",gap:4,fontSize:10,fontWeight:500,color:textMute,border:`1px solid ${border}`,borderRadius:99,padding:"2px 7px",whiteSpace:"nowrap",maxWidth:110,overflow:"hidden",textOverflow:"ellipsis" }}>
                    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
                      <path d={e.paySource === "cash" ? "M2 6h20v12H2zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" : src ? "M2 5h20v14H2zM2 10h20" : "M3 21h18M5 21V10M19 21V10M9 21v-7M15 21v-7M2 10l10-6 10 6"}/>
                    </svg>
                    {sourceName(e.paySource || "bank") || "Bank"}
                  </span>
                  <span style={{ fontSize:11,color:textMute,whiteSpace:"nowrap" }}>{when(e.date)}</span>
                  {Number(e.refunded) > 0 && <span style={{ fontSize:10,fontWeight:600,color:"#16a34a",background:"rgba(22,163,74,0.12)",borderRadius:99,padding:"2px 7px",whiteSpace:"nowrap" }}>↩ ₹{Number(e.refunded).toLocaleString("en-IN")}</span>}
                </span>
              </span>
              <span style={{ textAlign:"right",flexShrink:0 }}>
                <span style={{ display:"block",fontSize:15,fontWeight:600,letterSpacing:"-0.01em" }}>−₹{e.amount.toLocaleString("en-IN")}</span>
                <span style={{ display:"block",marginTop:3,fontSize:11,color:retroLine ? textMute : c }}>{e.category}</span>
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// BANK STATEMENT IMPORT (CSV)
// ════════════════════════════════════════════════════════════════════════════
// Reads the CSV most Indian banks export (HDFC, SBI, ICICI, Axis, Kotak…),
// finds the date / description / debit / credit columns, guesses a category
// for each spend and lets you review everything before anything is saved.
function parseCSV(text) {
  const t = String(text || "").replace(/^\uFEFF/, "");
  const sample = t.split(/\r?\n/).slice(0, 20).join("\n");
  const count = d => sample.split(d).length - 1;
  const delim = [",", ";", "\t", "|"].reduce((best, d) => (count(d) > count(best) ? d : best), ",");
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ""));
}

const MONTHS_IDX = { jan:0, feb:1, mar:2, apr:3, may:4, jun:5, jul:6, aug:7, sep:8, sept:8, oct:9, nov:10, dec:11 };
// Indian banks write dd/mm/yyyy; also handles yyyy-mm-dd, 05-Dec-26,
// 05 Dec 2026, Dec 05, 2026, and swaps US-style mm/dd when it's unambiguous.
function parseStatementDate(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const full = y => (y < 100 ? 2000 + y : y);
  const make = (y, mo, d) => {
    if (!(mo >= 0 && mo <= 11) || y < 1990 || y > 2100 || !(d >= 1 && d <= daysInMonth(y, mo))) return null;
    return `${y}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  };
  const monthOf = w => { const k = w.toLowerCase(); return MONTHS_IDX[k.slice(0, 4)] ?? MONTHS_IDX[k.slice(0, 3)]; };
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return make(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/))) {
    let d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    return make(full(+m[3]), mo - 1, d);
  }
  if ((m = s.match(/^(\d{1,2})[-/ ]?([A-Za-z]{3,9})[-/ ,]*(\d{2,4})/))) {
    const mo = monthOf(m[2]);
    return mo == null ? null : make(full(+m[3]), mo, +m[1]);
  }
  if ((m = s.match(/^([A-Za-z]{3,9})[ -](\d{1,2}),?[ -](\d{4})/))) {
    const mo = monthOf(m[1]);
    return mo == null ? null : make(+m[3], mo, +m[2]);
  }
  return null;
}
// "1,234.50", "(1,234.50)", "-1234.5", "1,234.50 Dr" → number + Dr/Cr hint.
function parseStatementAmount(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { value: 0, hint: "" };
  const hint = /\bdr\.?$/i.test(s) ? "dr" : /\bcr\.?$/i.test(s) ? "cr" : "";
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  const v = parseFloat(s.replace(/[^\d.]/g, ""));
  return { value: Number.isFinite(v) ? (neg ? -v : v) : 0, hint };
}
function detectStatementColumns(rows) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const r = rows[i].map(c => String(c).trim().toLowerCase());
    const find = (re, skip = []) => r.findIndex((c, j) => !skip.includes(j) && re.test(c));
    const date = find(/date|\bdt\b/);
    const desc = find(/narration|description|particular|remark|details|merchant|payee/);
    if (date === -1 || desc === -1) continue;
    const type = find(/^(dr\s*\/\s*cr|cr\s*\/\s*dr|type|txn type|debit\s*\/\s*credit)$/);
    const skip = type >= 0 ? [type] : [];
    const debit = find(/withdrawal|debit|^dr\.?$|paid out|money out/, skip);
    const credit = find(/deposit|credit|^cr\.?$|paid in|money in/, skip);
    const amount = debit === -1 && credit === -1 ? find(/amount|amt/, skip) : -1;
    return { header: i, date, desc, debit, credit, amount, type };
  }
  return null;
}
function statementTransactions(rows, map, flip) {
  const out = [];
  for (let i = map.header + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = parseStatementDate(r[map.date]);
    if (!date) continue;                       // skips footers, totals and blank lines
    const desc = String(r[map.desc] ?? "").trim().replace(/\s+/g, " ");
    let debit = 0, credit = 0;
    if (map.debit >= 0 || map.credit >= 0) {
      if (map.debit >= 0) debit = Math.abs(parseStatementAmount(r[map.debit]).value);
      if (map.credit >= 0) credit = Math.abs(parseStatementAmount(r[map.credit]).value);
    } else if (map.amount >= 0) {
      const a = parseStatementAmount(r[map.amount]);
      const type = map.type >= 0 ? String(r[map.type] || "").toLowerCase() : "";
      const isCr = /cr|credit|deposit/.test(type) || a.hint === "cr";
      const isDr = /dr|debit|withdraw/.test(type) || a.hint === "dr";
      if (isCr && !isDr) credit = Math.abs(a.value);
      else if (isDr) debit = Math.abs(a.value);
      else if (a.value < 0) debit = -a.value;   // most exports show spends as negative
      else credit = a.value;
      if (flip && !isCr && !isDr) { const t = debit; debit = credit; credit = t; }
    }
    if (debit > 0 || credit > 0) out.push({ date, desc, debit: round2(debit), credit: round2(credit) });
  }
  return out;
}
function normNote(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); }
// Category guess: same note seen before → that category; else merchant keywords.
function guessCategory(desc, categories, history) {
  const names = categories.map(c => c.name);
  const n = normNote(desc);
  if (history[n] && names.includes(history[n])) return history[n];
  for (const h of CATEGORY_HINTS) {
    if (h.words.some(w => n.includes(w))) {
      const match = categories.find(c => c.name.toLowerCase() === h.cat.toLowerCase());
      if (match) return match.name;
    }
  }
  return names.includes("Others") ? "Others" : (names[0] || "Others");
}

function StatementImport({ categories, expenses, banks, cards, onImport, onClose, dark, cardBg, border, textMain, textMute, subbg, inputBg, inputBorder, accent, isRetro }) {
  const ink = dark ? RETRO_THEME_DARK.border : RETRO_THEME.border;
  const inputStyle = { background:inputBg,border:isRetro?`2.5px solid ${inputBorder}`:`1px solid ${inputBorder}`,color:textMain,borderRadius:isRetro?0:10,padding:"8px 10px",fontSize:13,outline:"none",width:"100%",boxSizing:"border-box" };
  const btnPrimary = { background:accent,color:isRetro?(dark?onAccent(accent):ink):onAccent(accent),border:isRetro?`2.5px solid ${ink}`:"none",borderRadius:isRetro?0:12,padding:"10px 16px",fontSize:14,fontWeight:700,cursor:"pointer" };
  const btnSecondary = { background:isRetro?cardBg:(dark?tn("#374151"):"#f3f4f6"),color:textMain,border:isRetro?`2px solid ${ink}`:"none",borderRadius:isRetro?0:10,padding:"6px 10px",fontSize:12,fontWeight:600,cursor:"pointer" };

  const defaultSrc = (() => { const d = banks.find(b => b.isDefault) || banks[0]; return d ? `bank:${d.id}` : "cash"; })();
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState("");
  const [map, setMap] = useState(null);
  const [flip, setFlip] = useState(false);
  const [picks, setPicks] = useState({});
  const [src, setSrc] = useState(defaultSrc);
  const [adjust, setAdjust] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  const history = useMemo(() => {
    const m = {};
    expenses.forEach(e => { const k = normNote(e.note); if (k) m[k] = e.category; });
    return m;
  }, [expenses]);

  function handleFile(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setError("That file is too large (max 5 MB)."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCSV(reader.result);
      if (parsed.length < 2) { setError("No rows found in that file. Export the statement as CSV and try again."); return; }
      setRows(parsed);
      setMap(detectStatementColumns(parsed) || { header:0, date:-1, desc:-1, debit:-1, credit:-1, amount:-1, type:-1 });
      setFileName(f.name); setPicks({}); setError("");
    };
    reader.onerror = () => setError("Couldn't read that file.");
    reader.readAsText(f);
  }

  const txns = useMemo(() => (rows && map && map.date >= 0 && map.desc >= 0 ? statementTransactions(rows, map, flip) : []), [rows, map, flip]);
  const spends = useMemo(() => txns.filter(t => t.debit > 0).map((t, idx) => ({
    ...t, idx,
    dup: expenses.some(e => e.date === t.date && Math.abs(e.amount - t.debit) < 0.01),
    guess: guessCategory(t.desc, categories, history),
  })), [txns, expenses, categories, history]);
  const creditCount = txns.filter(t => t.credit > 0).length;
  const pickOf = d => picks[d.idx] || { on: !d.dup, category: d.guess };
  const selected = spends.filter(d => pickOf(d).on);
  const total = round2(selected.reduce((s, d) => s + d.debit, 0));
  const setPick = (d, patch) => setPicks(p => ({ ...p, [d.idx]: { ...pickOf(d), ...patch } }));
  const setAll = on => { const n = {}; spends.forEach(d => { n[d.idx] = { ...pickOf(d), on }; }); setPicks(n); };
  const amountOnly = map && map.debit < 0 && map.credit < 0 && map.amount >= 0 && map.type < 0;

  const header = rows && map ? (rows[map.header] || []) : [];
  const colSelect = (key, label, optional) => (
    <label style={{ display:"flex",flexDirection:"column",gap:3,fontSize:11,fontWeight:600,color:textMute }}>
      {label}
      <select value={map[key]} onChange={e => setMap(m => ({ ...m, [key]: Number(e.target.value) }))} style={{ ...inputStyle,padding:"5px 6px",fontSize:12 }}>
        <option value={-1}>{optional ? "— none —" : "— pick a column —"}</option>
        {header.map((h, i) => <option key={i} value={i}>{String(h).trim() || `Column ${i + 1}`}</option>)}
      </select>
    </label>
  );
  const sources = [
    ...banks.map(b => ({ id:`bank:${b.id}`, label:b.name })),
    { id:"cash", label:"Cash" },
    ...(cards || []).map(c => ({ id:`card:${c.id}`, label:`${c.name} (card)` })),
  ];

  return (
    <>
      <div onClick={onClose} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.4)",zIndex:300 }}/>
      <div role="dialog" aria-label="Import bank statement" style={{ position:"fixed",bottom:0,left:0,right:0,zIndex:301,background:cardBg,borderRadius:isRetro?0:"20px 20px 0 0",maxHeight:"90vh",maxWidth:640,margin:"0 auto",display:"flex",flexDirection:"column",boxShadow:"0 -8px 32px rgba(0,0,0,0.18)" }}>
        <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 20px 8px" }}>
          <p style={{ margin:0,fontSize:16,fontWeight:700,color:textMain }}>Import bank statement</p>
          <button onClick={onClose} aria-label="Close" style={{ ...btnSecondary,background:"none",border:`1px solid ${border}` }}>✕ Close</button>
        </div>
        <div style={{ overflowY:"auto",padding:"0 20px 20px" }}>
          {!rows ? (
            <>
              <p style={{ margin:"0 0 12px",fontSize:12,color:textMute,lineHeight:1.6 }}>
                Download your statement from net banking as <strong>CSV</strong> (Excel/PDF won't work — most banks offer CSV next to them), then pick it here. Nothing is saved until you review and confirm.
              </p>
              <button onClick={() => fileRef.current?.click()} style={{ ...btnPrimary,width:"100%" }}>Choose CSV file</button>
              <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" onChange={handleFile} style={{ display:"none" }}/>
            </>
          ) : (
            <>
              <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:10 }}>
                <span style={{ flex:1,fontSize:12,color:textMute,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{fileName}</span>
                <button onClick={() => { setRows(null); setMap(null); }} style={btnSecondary}>Change file</button>
              </div>
              <p style={{ margin:"0 0 6px",fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.06em",color:textMute }}>Columns</p>
              <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:10 }}>
                {colSelect("date", "Date")}
                {colSelect("desc", "Description")}
                {colSelect("debit", "Withdrawal / Debit", true)}
                {colSelect("credit", "Deposit / Credit", true)}
                {colSelect("amount", "Single amount column", true)}
                {colSelect("type", "Dr/Cr column", true)}
              </div>
              {(map.date < 0 || map.desc < 0) && <p style={{ margin:"0 0 10px",fontSize:12,color:"#ef4444" }}>Pick the Date and Description columns above.</p>}
              {amountOnly && (
                <label style={{ display:"flex",alignItems:"center",gap:8,fontSize:12,color:textMain,marginBottom:10 }}>
                  <input type="checkbox" checked={flip} onChange={e => setFlip(e.target.checked)}/>
                  Positive amounts are spends (common in credit card exports)
                </label>
              )}
              {spends.length > 0 && (
                <>
                  <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:6 }}>
                    <span style={{ flex:1,fontSize:12,color:textMain }}>
                      <strong>{selected.length}</strong> of {spends.length} spends selected · ₹{total.toLocaleString("en-IN")}
                      {creditCount > 0 && <span style={{ color:textMute }}> · {creditCount} credits skipped</span>}
                    </span>
                    <button onClick={() => setAll(true)} style={btnSecondary}>All</button>
                    <button onClick={() => setAll(false)} style={btnSecondary}>None</button>
                  </div>
                  <div style={{ border:`1px solid ${border}`,borderRadius:isRetro?0:10,marginBottom:12,maxHeight:"38vh",overflowY:"auto" }}>
                    {spends.slice(0, 400).map((d, i) => {
                      const p = pickOf(d);
                      return (
                        <div key={d.idx} style={{ display:"flex",alignItems:"center",gap:8,padding:"7px 10px",borderTop:i===0?"none":`1px solid ${border}`,opacity:p.on?1:0.5,background:d.dup?(dark?"rgba(245,158,11,0.07)":"#fffbeb"):"transparent" }}>
                          <input type="checkbox" checked={p.on} onChange={e => setPick(d, { on: e.target.checked })} aria-label={`Include ${d.desc}`}/>
                          <div style={{ flex:1,minWidth:0 }}>
                            <p style={{ margin:0,fontSize:12,color:textMain,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{d.desc || "—"}</p>
                            <p style={{ margin:0,fontSize:11,color:textMute }}>{formatDate(d.date)}{d.dup ? " · possible duplicate" : ""}</p>
                          </div>
                          <select value={p.category} onChange={e => setPick(d, { category: e.target.value })} aria-label="Category" style={{ ...inputStyle,width:110,padding:"4px 6px",fontSize:12 }}>
                            {categories.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                          </select>
                          <span style={{ fontSize:12,fontWeight:700,fontFamily:"'DM Mono',monospace",color:textMain,minWidth:64,textAlign:"right" }}>₹{d.debit.toLocaleString("en-IN")}</span>
                        </div>
                      );
                    })}
                  </div>
                  {spends.length > 400 && <p style={{ margin:"-6px 0 10px",fontSize:11,color:textMute }}>Showing the first 400 rows; all selected rows are imported.</p>}
                  <label style={{ display:"flex",flexDirection:"column",gap:3,fontSize:11,fontWeight:600,color:textMute,marginBottom:8 }}>
                    These were paid from
                    <select value={src} onChange={e => setSrc(e.target.value)} style={inputStyle}>
                      {sources.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </label>
                  <label style={{ display:"flex",alignItems:"flex-start",gap:8,fontSize:12,color:textMain,marginBottom:12,lineHeight:1.5 }}>
                    <input type="checkbox" checked={adjust} onChange={e => setAdjust(e.target.checked)} style={{ marginTop:3 }}/>
                    <span>Also deduct them from that balance<br/><span style={{ color:textMute,fontSize:11 }}>Leave off if the balance you entered in the app already matches your bank (it usually does).</span></span>
                  </label>
                  <button onClick={() => selected.length && onImport(selected.map(d => ({ date:d.date, amount:d.debit, note:d.desc.slice(0, 80), category:pickOf(d).category })), { paySource:src, adjustBalance:adjust })}
                    disabled={!selected.length} style={{ ...btnPrimary,width:"100%",opacity:selected.length?1:0.5 }}>
                    Import {selected.length} expense{selected.length === 1 ? "" : "s"}
                  </button>
                </>
              )}
              {map.date >= 0 && map.desc >= 0 && spends.length === 0 && (
                <p style={{ margin:0,fontSize:12,color:textMute }}>No spends found with these columns. Check the Withdrawal/Debit column above.</p>
              )}
            </>
          )}
          {error && <p style={{ margin:"10px 0 0",fontSize:12,color:"#ef4444" }}>{error}</p>}
        </div>
      </div>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// NET WORTH HISTORY
// ════════════════════════════════════════════════════════════════════════════
// One snapshot per month (the latest value seen that month), drawn as a line.
function NetWorthHistory({ history, cardStyle, textMain, textMute, mny }) {
  const keys = Object.keys(history || {}).filter(k => /^\d{4}-\d{2}$/.test(k)).sort().slice(-12);
  if (keys.length < 2) return null;
  const vals = keys.map(k => Number(history[k]) || 0);
  const max = Math.max(...vals), min = Math.min(...vals);
  const span = max - min || 1;
  const W = 300, H = 80, pad = 6;
  const pts = vals.map((v, i) => `${pad + (i * (W - 2 * pad)) / (vals.length - 1)},${pad + (H - 2 * pad) * (1 - (v - min) / span)}`);
  const change = vals[vals.length - 1] - vals[vals.length - 2];
  const lbl = k => `${MONTH_LABELS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;
  return (
    <div style={cardStyle}>
      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:8,gap:8 }}>
        <span style={{ fontSize:14,fontWeight:700,color:textMain }}>Net worth over time</span>
        <span className={mny} style={{ fontSize:12,fontWeight:700,color:change >= 0 ? "#16a34a" : "#ef4444" }}>
          {change >= 0 ? "+" : "-"}₹{Math.abs(change).toLocaleString("en-IN")} vs last month
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img"
        aria-label={`Net worth from ${lbl(keys[0])} to ${lbl(keys[keys.length - 1])}`}>
        <polyline points={pts.join(" ")} fill="none" stroke="#7c3aed" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
      </svg>
      <div style={{ display:"flex",justifyContent:"space-between",fontSize:10,color:textMute,marginTop:4 }}>
        <span>{lbl(keys[0])}</span><span>{lbl(keys[keys.length - 1])}</span>
      </div>
      <p style={{ margin:"6px 0 0",fontSize:10,color:textMute }}>One point per month, recorded while you use the app.</p>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// CREDIT CARDS TAB
// ════════════════════════════════════════════════════════════════════════════
// Lives under Bills next to Loans. Spending is logged as a normal expense with
// the card picked as "Pay from"; this tab tracks what's owed, the due date,
// and paying the bill in part or in full.
function CreditCardTab({ cards, setCards, expenses, banks, usableCash, payCardBill, showToast, today,
  dark, cardBg, border, textMute, textMain, subbg, inputBg, inputBorder, accent, isRetro, mny, focusCardId, clearFocus }) {
  const { border: cardBorder, shadow: cardShadow, radius: R_card } = cardChrome(isRetro, border);
  const safeAccent = accent || "#4f46e5";
  const ink = dark ? RETRO_THEME_DARK.border : RETRO_THEME.border;
  const inputStyle = { background:inputBg,border:isRetro?`2.5px solid ${inputBorder}`:`1px solid ${inputBorder}`,color:textMain,borderRadius:isRetro?0:12,padding:"8px 12px",fontSize:14,outline:"none",width:"100%",boxSizing:"border-box" };
  const btnPrimary = { background:safeAccent,color:isRetro?(dark?onAccent(safeAccent):ink):onAccent(safeAccent),border:isRetro?`2.5px solid ${ink}`:"none",borderRadius:isRetro?0:12,padding:"10px 16px",fontSize:14,fontWeight:isRetro?800:600,cursor:"pointer" };
  const btnSecondary = { background:isRetro?cardBg:(dark?tn("#374151"):"#f3f4f6"),color:isRetro?textMain:(dark?"#d1d5db":tn("#374151")),border:isRetro?`2px solid ${ink}`:"none",borderRadius:isRetro?0:12,padding:"8px 12px",fontSize:13,fontWeight:isRetro?700:500,cursor:"pointer" };
  const btnIcon = { background:"none",border:"none",cursor:"pointer",color:textMute,padding:0,width:32,height:32,minWidth:32,minHeight:32,borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 };

  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("");
  const [opening, setOpening] = useState("");
  const [billDay, setBillDay] = useState("1");
  const [dueDay, setDueDay] = useState("20");
  const [reward, setReward] = useState("");
  const [cardLast4, setCardLast4] = useState("");
  const [cardFinish, setCardFinish] = useState("");
  const [payId, setPayId] = useState(null);
  const [payAmt, setPayAmt] = useState("");
  const [paySrc, setPaySrc] = useState("cash");
  const [activityId, setActivityId] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);

  function defaultSrc() {
    const d = (banks||[]).find(b => b.isDefault) || (banks||[])[0];
    return d ? `bank:${d.id}` : "cash";
  }
  function openPay(id) {
    if (payId === id) { setPayId(null); return; }
    setPayId(id); setPayAmt(""); setPaySrc(defaultSrc());
  }
  // A reminder's "Pay" lands here with that card's pay panel already open.
  useEffect(() => {
    if (focusCardId == null) return;
    setPayId(focusCardId); setPayAmt(""); setPaySrc(defaultSrc());
    if (clearFocus) clearFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCardId]);

  function resetForm() { setName(""); setLimit(""); setOpening(""); setBillDay("1"); setDueDay("20"); setReward(""); setCardLast4(""); setCardFinish(""); setEditId(null); setShowForm(false); }
  function saveCard() {
    const lim = Number(limit);
    const open = String(opening).trim() === "" ? 0 : Number(opening);
    if (!name.trim()) { showToast("Give the card a name."); return; }
    if (!isValidAmount(lim)) { showToast("Enter a credit limit between 1 and 1,00,00,000."); return; }
    if (!Number.isFinite(open) || open < 0 || open > MAX_AMOUNT) { showToast("Enter a valid outstanding amount."); return; }
    const bd = Math.max(1, Math.min(28, Number(billDay) || 1));
    const dd = Math.max(1, Math.min(28, Number(dueDay) || 20));
    const rr = Math.max(0, Math.min(100, Number(reward) || 0));
    if (editId) {
      // Editing "current outstanding" is a manual correction (e.g. to match the
      // bank's app) - it doesn't touch any bank balance.
      const l4 = /^\d{4}$/.test(cardLast4) ? cardLast4 : "";
      setCards(prev => prev.map(c => c.id !== editId ? c : { ...c, name:name.trim(), limit:lim, outstanding:open, billDay:bd, dueDay:dd, rewardRate:rr, last4:l4, finish:cardFinish || c.finish || "" }));
      showToast("Card updated!");
    } else {
      setCards(prev => [...prev, { id:uid(), name:name.trim(), limit:lim, outstanding:open, billDay:bd, dueDay:dd, rewardRate:rr, payments:[], minMetMonths:[] }]);
      showToast("Card added!");
    }
    resetForm();
  }
  function editCard(c) {
    setEditId(c.id); setName(c.name); setLimit(String(c.limit)); setOpening(String(c.outstanding));
    setBillDay(String(c.billDay)); setDueDay(String(c.dueDay)); setReward(c.rewardRate ? String(c.rewardRate) : ""); setCardLast4(c.last4 || ""); setCardFinish(c.finish || ""); setShowForm(true);
  }
  function deleteCard(c) {
    // Removing a card with money still owed would make that debt vanish from
    // net worth, so the balance has to be cleared first.
    if ((Number(c.outstanding) || 0) > 0) { showToast("Clear the card's balance before removing it."); setDeleteConfirm(null); return; }
    setCards(prev => prev.filter(x => x.id !== c.id));
    setDeleteConfirm(null);
    if (payId === c.id) setPayId(null);
    showToast("Card removed.");
  }
  function submitPay(card) {
    if (payCardBill(card.id, payAmt, paySrc)) { setPayAmt(""); setPayId(null); }
  }
  function sourceLabel(src) {
    if (src === "cash") return "Cash";
    return (banks||[]).find(b => `bank:${b.id}` === src)?.name || "Bank";
  }

  const totalOutstanding = cards.reduce((s,c) => s + (Number(c.outstanding)||0), 0);
  const totalLimit = cards.reduce((s,c) => s + (Number(c.limit)||0), 0);
  const sources = [
    ...(banks||[]).map(b => ({ id:`bank:${b.id}`, label:b.name, balance:Number(b.balance)||0 })),
    { id:"cash", label:"Cash", balance:Number(usableCash)||0 },
  ];

  return (
    <div style={{ paddingBottom:20 }}>
      {cards.length>0 && (
        <div style={{ background:dark?"linear-gradient(135deg,#2e1065,#1e1b4b)":"linear-gradient(135deg,#f5f3ff,#eef2ff)",border:isRetro?cardBorder:(dark?"1px solid #4c1d95":"1px solid #ddd6fe"),borderRadius:R_card,boxShadow:cardShadow,padding:16,marginBottom:12,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
          <div>
            <p style={{ margin:0,fontSize:11,fontWeight:600,textTransform:"uppercase",letterSpacing:"0.08em",color:dark?"#c4b5fd":"#7c3aed" }}>Total card dues</p>
            <p className={mny} style={{ margin:"4px 0 0",fontSize:28,fontWeight:800,fontFamily:"'DM Mono',monospace",color:dark?"#c4b5fd":"#6d28d9",letterSpacing:"-1px" }}>₹{totalOutstanding.toLocaleString("en-IN")}</p>
            <p className={mny} style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>of ₹{totalLimit.toLocaleString("en-IN")} total limit</p>
          </div>
          <IconTile d={ICON_PATHS.card} size={44}/>
        </div>
      )}

      {!showForm
        ? <button onClick={() => setShowForm(true)} style={{ ...btnPrimary,width:"100%",marginBottom:12,display:"flex",alignItems:"center",justifyContent:"center",gap:6 }}><PlusIcon/> Add Credit Card</button>
        : <div style={{ background:cardBg,border:cardBorder,borderRadius:R_card,padding:16,marginBottom:12,boxShadow:cardShadow }}>
            <h2 style={{ margin:"0 0 12px",fontSize:14,fontWeight:700,color:textMain }}>{editId ? "Edit card" : "New credit card"}</h2>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Card name (e.g. HDFC Millennia)" style={{ ...inputStyle,marginBottom:8 }}/>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Credit limit (₹)</p><input type="number" inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} placeholder="100000" style={inputStyle}/></div>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Current outstanding (₹)</p><input type="number" inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value)} placeholder="0" style={inputStyle}/></div>
            </div>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:6 }}>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Statement day (1–28)</p><input type="number" inputMode="numeric" value={billDay} onChange={e => setBillDay(e.target.value)} min="1" max="28" style={inputStyle}/></div>
              <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Payment due day (1–28)</p><input type="number" inputMode="numeric" value={dueDay} onChange={e => setDueDay(e.target.value)} min="1" max="28" style={inputStyle}/></div>
            </div>
            <input type="number" inputMode="decimal" value={reward} onChange={e => setReward(e.target.value)} placeholder="Rewards / cashback % (optional, e.g. 1.5)" style={{ ...inputStyle,marginBottom:6 }}/>
            {editId && <>
              <input value={cardLast4} onChange={e => setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="Last 4 digits (optional)" aria-label="Last 4 digits" style={{ ...inputStyle,marginBottom:8 }}/>
              <FinishPicker value={cardFinish} onChange={setCardFinish} kind="credit" name={name} textMute={textMute}/>
            </>}
            <p style={{ margin:"0 0 10px",fontSize:10,color:textMute }}>Reminder shows 3 days before the due date. Spend on this card by picking it under "Pay from" when you add an expense.</p>
            <div style={{ display:"flex",gap:8 }}>
              <button onClick={saveCard} style={{ ...btnPrimary,flex:1 }}>{editId ? "Update" : "Add Card"}</button>
              <button onClick={resetForm} style={btnSecondary}>Cancel</button>
            </div>
          </div>
      }

      {cards.length===0 && !showForm && (
        <div style={{ background:cardBg,border:cardBorder,borderRadius:R_card,padding:40,textAlign:"center",boxShadow:cardShadow }}>
          <div style={{ marginBottom:8 }}><IconTile d={ICON_PATHS.card} size={52}/></div>
          <p style={{ margin:0,fontSize:14,fontWeight:600,color:textMain }}>No credit cards yet</p>
          <p style={{ margin:"4px 0 0",fontSize:12,color:textMute }}>Track card spends, dues and bill payments</p>
        </div>
      )}

      {cards.map(card => {
        const out = Number(card.outstanding) || 0;
        const lim = Number(card.limit) || 0;
        const util = lim > 0 ? Math.min(100, Math.round((out / lim) * 100)) : 0;
        const avail = Math.max(0, lim - out);
        const minDue = cardMinDue(out);
        const dueStr = getCardNextDueDate(card, today);
        const days = daysFromToday(dueStr);
        const cycle = dueStr.slice(0, 7);
        const paidCycle = cardPaidInCycle(card, cycle);
        const minMet = (card.minMetMonths || []).includes(cycle);
        const status = out <= 0 ? { text:"No dues", color:"#16a34a" }
          : days < 0   ? { text:`${Math.abs(days)}d overdue`, color:"#ef4444" }
          : days === 0 ? { text:"Due today", color:"#f97316" }
          : days <= 3  ? { text:`Due in ${days}d`, color:"#f59e0b" }
          :              { text:`Due ${formatDate(dueStr)}`, color:textMute };
        const utilColor = util >= 75 ? "#ef4444" : util >= 30 ? "#f59e0b" : "#16a34a";
        const isPaying = payId === card.id;
        const showActivity = activityId === card.id;
        const confirming = deleteConfirm === card.id;
        const charges = showActivity
          ? expenses.filter(e => e.paySource === `card:${card.id}`).sort((a,b) => b.date.localeCompare(a.date)).slice(0, 10)
          : [];
        const payments = showActivity
          ? [...(card.payments || [])].sort((a,b) => b.date.localeCompare(a.date)).slice(0, 10)
          : [];
        const stmt = cardStatement(card, expenses, today);

        return (
          <div key={card.id} style={{ background:cardBg,border:cardBorder,borderRadius:R_card,marginBottom:10,overflow:"hidden",boxShadow:cardShadow }}>
            <div style={{ padding:"14px 16px" }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8,gap:8 }}>
                <div style={{ minWidth:0 }}>
                  <p style={{ margin:0,fontSize:15,fontWeight:700,color:textMain }}>{card.name}</p>
                  <p style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>Statement day {card.billDay} · due day {card.dueDay}</p>
                </div>
                <div style={{ textAlign:"right",flexShrink:0 }}>
                  <p className={mny} style={{ margin:0,fontSize:20,fontWeight:800,color:out>0?"#7c3aed":"#16a34a",fontFamily:"'DM Mono',monospace" }}>₹{out.toLocaleString("en-IN")}</p>
                  <span style={{ fontSize:11,fontWeight:700,color:status.color }}>{status.text}</span>
                </div>
              </div>

              <div style={{ marginBottom:8 }}>
                <div style={{ height:6,borderRadius:isRetro?0:99,background:dark?tn("#1f2937"):"#f3f4f6",overflow:"hidden",border:isRetro?`2px solid ${ink}`:"none" }}>
                  <div style={{ height:"100%",borderRadius:isRetro?0:99,width:`${util}%`,background:utilColor,transition:"width 0.5s" }}/>
                </div>
                <div className={mny} style={{ display:"flex",justifyContent:"space-between",fontSize:11,color:textMute,marginTop:4,gap:8,flexWrap:"wrap" }}>
                  <span>{util}% used · ₹{avail.toLocaleString("en-IN")} available</span>
                  {out > 0 && <span>Min due ₹{minDue.toLocaleString("en-IN")}</span>}
                </div>
              </div>

              <div className={mny} style={{ display:"flex",gap:12,flexWrap:"wrap",fontSize:11,color:textMute,marginBottom:8 }}>
                <span>Statement {formatDate(stmt.closeStr)}: <strong style={{ color:textMain }}>₹{stmt.billed.toLocaleString("en-IN")}</strong></span>
                <span>Unbilled: <strong style={{ color:textMain }}>₹{stmt.unbilled.toLocaleString("en-IN")}</strong></span>
                {Number(card.rewardRate) > 0 && (
                  <span>Rewards this cycle: <strong style={{ color:"#16a34a" }}>≈₹{Math.round(stmt.unbilled * Number(card.rewardRate) / 100).toLocaleString("en-IN")}</strong></span>
                )}
              </div>

              {out > 0 && minMet && (
                <p className={mny} style={{ margin:"0 0 8px",fontSize:11,color:"#16a34a",fontWeight:600 }}>
                  ✓ Minimum covered for the {formatDate(dueStr)} bill · ₹{paidCycle.toLocaleString("en-IN")} paid so far
                </p>
              )}

              <div style={{ display:"flex",gap:6,flexWrap:"wrap",alignItems:"center" }}>
                {out > 0 && (
                  <button onClick={() => openPay(card.id)} style={{ ...btnPrimary,fontSize:12,padding:"6px 14px",background:isPaying?(dark?tn("#374151"):"#6b7280"):"#16a34a",color:isRetro?ink:"#fff" }}>
                    {isPaying ? "Close" : "Pay bill"}
                  </button>
                )}
                <button onClick={() => setActivityId(showActivity ? null : card.id)} style={{ ...btnSecondary,fontSize:12,padding:"6px 12px" }}>{showActivity ? "Hide" : "View"} activity</button>
                <button onClick={() => editCard(card)} style={btnIcon} title="Edit" aria-label="Edit"><EditIcon/></button>
                {confirming
                  ? <button onClick={() => deleteCard(card)} style={{ background:"#ef4444",color:"#fff",border:"none",borderRadius:8,padding:"4px 8px",fontSize:10,fontWeight:700,cursor:"pointer" }}>Confirm?</button>
                  : <button onClick={() => setDeleteConfirm(card.id)} style={btnIcon} title="Remove" aria-label="Remove"><TrashIcon/></button>
                }
              </div>
            </div>

            {isPaying && (
              <div style={{ padding:"12px 16px",borderTop:`1px solid ${border}`,background:subbg }}>
                <p style={{ margin:"0 0 6px",fontSize:11,fontWeight:600,color:textMute }}>Pay from</p>
                <div style={{ display:"flex",gap:6,flexWrap:"wrap",marginBottom:8 }}>
                  {sources.map(src => {
                    const active = paySrc === src.id;
                    return (
                      <button key={src.id} onClick={() => setPaySrc(src.id)}
                        style={{ padding:"6px 10px",borderRadius:isRetro?0:99,fontSize:12,fontWeight:active?700:500,cursor:"pointer",
                          background:active?safeAccent:cardBg,color:active?(isRetro?ink:onAccent(safeAccent)):textMute,
                          border:isRetro?`2px solid ${ink}`:`1px solid ${active?safeAccent:border}` }}>
                        {src.label}<span className={mny} style={{ opacity:0.75,marginLeft:5 }}>₹{src.balance.toLocaleString("en-IN")}</span>
                      </button>
                    );
                  })}
                </div>
                <div style={{ display:"flex",gap:6,marginBottom:8,flexWrap:"wrap" }}>
                  {minDue < out && !minMet && (
                    <button onClick={() => setPayAmt(String(Math.max(0, minDue - paidCycle) || minDue))} style={{ ...btnSecondary,padding:"5px 10px",fontSize:12 }}>
                      Minimum ₹{(Math.max(0, minDue - paidCycle) || minDue).toLocaleString("en-IN")}
                    </button>
                  )}
                  <button onClick={() => setPayAmt(String(out))} style={{ ...btnSecondary,padding:"5px 10px",fontSize:12 }}>Full ₹{out.toLocaleString("en-IN")}</button>
                </div>
                <div style={{ display:"flex",gap:8 }}>
                  <input type="number" inputMode="decimal" value={payAmt} autoFocus
                    onChange={e => setPayAmt(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") submitPay(card); }}
                    placeholder={`Any amount up to ₹${out.toLocaleString("en-IN")}`}
                    style={{ ...inputStyle,flex:1 }}/>
                  <button onClick={() => submitPay(card)} style={btnPrimary}>Pay</button>
                </div>
                {isValidAmount(payAmt) && Number(payAmt) < out && (
                  <p style={{ margin:"6px 0 0",fontSize:11,color:"#b45309",fontWeight:600 }}>
                    Paying less than the full amount usually means interest (around 3–3.75% a month) on the whole balance, and new spends lose their interest-free period.
                  </p>
                )}
                {days < 0 && <p style={{ margin:"6px 0 0",fontSize:11,color:"#ef4444",fontWeight:600 }}>Overdue — a late fee may already apply.</p>}
                <p style={{ margin:"6px 0 0",fontSize:10,color:textMute }}>
                  Pay part or all of the balance. Bill payments aren't counted as expenses — the purchases already were when you made them on the card.
                </p>
              </div>
            )}

            {showActivity && (
              <div style={{ borderTop:`1px solid ${border}`,padding:"10px 16px 12px" }}>
                <p style={{ margin:"0 0 6px",fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.06em",color:textMute }}>Recent payments</p>
                {payments.length === 0
                  ? <p style={{ margin:"0 0 10px",fontSize:12,color:textMute }}>No payments yet.</p>
                  : <div style={{ marginBottom:10 }}>
                      {payments.map(p => (
                        <div key={p.id} style={{ display:"flex",justifyContent:"space-between",fontSize:12,padding:"4px 0",gap:8 }}>
                          <span style={{ color:textMute }}>{formatDate(p.date)} · from {sourceLabel(p.source)}</span>
                          <span className={mny} style={{ color:"#16a34a",fontWeight:700,fontFamily:"'DM Mono',monospace" }}>-₹{Number(p.amount).toLocaleString("en-IN")}</span>
                        </div>
                      ))}
                    </div>
                }
                <p style={{ margin:"0 0 6px",fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.06em",color:textMute }}>Recent spends</p>
                {charges.length === 0
                  ? <p style={{ margin:0,fontSize:12,color:textMute }}>No spends on this card yet. Pick it under "Pay from" when adding an expense.</p>
                  : charges.map(e => (
                      <div key={e.id} style={{ display:"flex",justifyContent:"space-between",fontSize:12,padding:"4px 0",gap:8 }}>
                        <span style={{ color:textMute,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{formatDate(e.date)} · {e.category}{e.note ? ` · ${e.note}` : ""}</span>
                        <span className={mny} style={{ color:"#ef4444",fontWeight:700,fontFamily:"'DM Mono',monospace",flexShrink:0 }}>+₹{Number(e.amount).toLocaleString("en-IN")}</span>
                      </div>
                    ))
                }
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// SAVINGS GOALS
// ════════════════════════════════════════════════════════════════════════════
function SavingsGoals({ goals, dark, cardBg, border, textMute, textMain, subbg, inputBg, inputBorder, today,
  showGoalForm, setShowGoalForm, goalName, setGoalName, goalTarget, setGoalTarget,
  goalDeadline, setGoalDeadline, goalEditId, setGoalEditId, saveGoal, deleteGoal, editGoal, accent, isRetro,
  banks, usableCash, unallocatedSavings, allocatedToGoals,
  goalFundId, goalFundAmt, setGoalFundAmt, goalFundMode, goalFundSource, setGoalFundSource,
  openGoalFunder, fundGoal, unfundGoal, mny }) {
  const { border: cardBorder, shadow: cardShadow, radius: R_card } = cardChrome(isRetro, border);
  const safeAccent = accent || "#4f46e5";
  const inputStyle = { background:inputBg,border:isRetro?`2.5px solid ${inputBorder}`:`1px solid ${inputBorder}`,color:textMain,borderRadius:isRetro?0:12,padding:"8px 12px",fontSize:14,outline:"none",width:"100%",boxSizing:"border-box" };
  const btnPrimary = { background:safeAccent,color:isRetro?(dark?onAccent(safeAccent):RETRO_THEME.border):onAccent(safeAccent),border:isRetro?`2.5px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:"none",borderRadius:isRetro?0:12,padding:"10px 16px",fontSize:14,fontWeight:isRetro?800:600,cursor:"pointer" };
  const btnSecondary = { background:isRetro?cardBg:(dark?tn("#374151"):"#f3f4f6"),color:isRetro?(dark?RETRO_THEME_DARK.textMain:RETRO_THEME.textMain):(dark?"#d1d5db":tn("#374151")),border:isRetro?`2px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:"none",borderRadius:isRetro?0:12,padding:"8px 12px",fontSize:13,fontWeight:isRetro?700:500,cursor:"pointer" };

  const cash = Number(usableCash) || 0;
  const sources = [
    ...(banks || []).map(b => ({ id:`bank:${b.id}`, label:b.name, balance:Number(b.balance)||0 })),
    { id:"cash", label:"Cash", balance:cash },
  ];

  return (
    <div style={{ marginBottom:12 }}>
      <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4 }}>
        <p style={{ margin:0,fontSize:14,fontWeight:700,color:textMain }}>Savings Goals</p>
        {!showGoalForm && (
          <button onClick={() => setShowGoalForm(true)} style={{ ...btnSecondary,fontSize:12,padding:"5px 12px",display:"flex",alignItems:"center",gap:4 }}>
            <PlusIcon/>New
          </button>
        )}
      </div>
      <p className={mny} style={{ margin:"0 0 10px",fontSize:11,color:textMute }}>
        ₹{allocatedToGoals.toLocaleString("en-IN")} set aside · ₹{unallocatedSavings.toLocaleString("en-IN")} savings unallocated
      </p>

      {showGoalForm && (
        <div style={{ background:cardBg,border:cardBorder,borderRadius:R_card,padding:14,marginBottom:12,boxShadow:cardShadow }}>
          <input value={goalName} onChange={e => setGoalName(e.target.value)} placeholder="Goal name (e.g. Goa trip, new laptop)" style={{ ...inputStyle,marginBottom:8 }}/>
          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
            <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Target (₹)</p><input type="number" inputMode="decimal" value={goalTarget} onChange={e => setGoalTarget(e.target.value)} placeholder="35000" style={inputStyle}/></div>
            <div><p style={{ margin:"0 0 4px",fontSize:11,color:textMute }}>Need it by (optional)</p><input type="date" value={goalDeadline} min={today} onChange={e => setGoalDeadline(e.target.value)} style={inputStyle}/></div>
          </div>
          <p style={{ margin:"0 0 10px",fontSize:11,color:textMute }}>Add a date and we&rsquo;ll work out what to put aside each week.</p>
          <div style={{ display:"flex",gap:8 }}>
            <button onClick={saveGoal} style={{ ...btnPrimary,flex:1 }}>{goalEditId?"Update":"Add Goal"}</button>
            <button onClick={() => { setShowGoalForm(false); setGoalName(""); setGoalTarget(""); setGoalDeadline(""); setGoalEditId(null); }} style={btnSecondary}>Cancel</button>
          </div>
        </div>
      )}

      {goals.length===0 && !showGoalForm && (
        <div style={{ background:cardBg,border:isRetro?cardBorder:`1px dashed ${border}`,borderRadius:R_card,padding:"20px 16px",textAlign:"center",boxShadow:cardShadow }}>
          <IconTile d={ICON_PATHS.target} size={40}/>
          <p style={{ margin:"6px 0 2px",fontSize:13,fontWeight:600,color:textMain }}>No goals yet</p>
          <p style={{ margin:0,fontSize:12,color:textMute }}>Planning a trip? Set a target and put money aside for it.</p>
        </div>
      )}

      {goals.map(g => {
        const saved = Number(g.saved) || 0;
        const target = Number(g.target) || 0;
        const pct = target > 0 ? Math.min(100, Math.round((saved/target)*100)) : 0;
        const reached = saved >= target && target > 0;
        const needed = Math.max(0, target - saved);
        const pace = goalPacing(g, today);
        const isOpen = goalFundId === g.id;
        const adding = goalFundMode === "add";

        return (
          <div key={g.id} style={{ background:cardBg,border:isRetro?cardBorder:`1px solid ${reached?(dark?"#065f46":"#bbf7d0"):border}`,borderRadius:R_card,padding:14,marginBottom:10,boxShadow:cardShadow }}>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8 }}>
              <div style={{ minWidth:0 }}>
                <div style={{ display:"flex",alignItems:"center",gap:6,flexWrap:"wrap" }}>
                  <p style={{ margin:0,fontSize:14,fontWeight:700,color:textMain }}>{g.name}</p>
                  {reached && <span style={{ fontSize:11,fontWeight:700,padding:"1px 7px",borderRadius:isRetro?0:99,background:dark?"#052e16":"#dcfce7",color:dark?"#34d399":"#065f46" }}>✓ Funded</span>}
                </div>
                <p className={mny} style={{ margin:"2px 0 0",fontSize:12,color:textMute }}>₹{saved.toLocaleString("en-IN")} of ₹{target.toLocaleString("en-IN")} set aside</p>
              </div>
              <div style={{ display:"flex",gap:6,flexShrink:0 }}>
                <button onClick={() => editGoal(g)} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,padding:3 }}><EditIcon/></button>
                <button onClick={() => deleteGoal(g.id)} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,padding:3 }}><TrashIcon/></button>
              </div>
            </div>

            <div style={{ width:"100%",height:8,borderRadius:isRetro?0:99,background:isRetro?cardBg:(dark?tn("#1f2937"):"#f3f4f6"),overflow:"hidden",marginBottom:6,border:isRetro?`2px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:"none" }}>
              <div style={{ height:"100%",borderRadius:isRetro?0:99,width:`${pct}%`,background:reached?"linear-gradient(to right,#059669,#34d399)":safeAccent,transition:"width 0.6s ease" }}/>
            </div>
            <div style={{ display:"flex",justifyContent:"space-between",gap:8,fontSize:11,color:textMute,flexWrap:"wrap" }}>
              <span style={{ fontWeight:700,color:reached?(dark?"#34d399":"#059669"):safeAccent }}>{pct}%</span>
              {!reached && <span className={mny}>₹{needed.toLocaleString("en-IN")} to go</span>}
              {pace && !reached && (
                <span style={{ color:pace.overdue||pace.days<=7?"#f97316":textMute }}>
                  {pace.overdue ? "Past the date" : `${pace.days}d left`}
                </span>
              )}
            </div>

            {/* Pacing hint - the point of a dated short-term goal */}
            {pace && !reached && !pace.overdue && (
              <p className={mny} style={{ margin:"8px 0 0",fontSize:11,color:textMute,background:subbg,borderRadius:isRetro?0:8,padding:"6px 9px",border:isRetro?`2px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:"none" }}>
                Put aside <strong style={{ color:textMain }}>₹{pace.perWeek.toLocaleString("en-IN")}/week</strong>
                {pace.days >= 45 ? <> or <strong style={{ color:textMain }}>₹{pace.perMonth.toLocaleString("en-IN")}/month</strong></> : null} to make it.
              </p>
            )}

            {/* Actions */}
            <div style={{ display:"flex",gap:6,marginTop:10 }}>
              <button onClick={() => openGoalFunder(g.id,"add")} disabled={reached}
                style={{ ...btnPrimary,flex:1,padding:"8px 12px",fontSize:13,opacity:reached?0.5:1,cursor:reached?"default":"pointer" }}>
                {isOpen && adding ? "Close" : "Set money aside"}
              </button>
              {saved > 0 && (
                <button onClick={() => openGoalFunder(g.id,"withdraw")} style={{ ...btnSecondary,padding:"8px 12px",fontSize:13 }}>
                  {isOpen && !adding ? "Close" : "Take out"}
                </button>
              )}
            </div>

            {isOpen && (
              <div style={{ marginTop:10,paddingTop:10,borderTop:`1px solid ${border}` }}>
                <p style={{ margin:"0 0 6px",fontSize:11,fontWeight:600,color:textMute }}>
                  {adding ? "Take from" : "Return to"}
                </p>
                <div style={{ display:"flex",gap:6,flexWrap:"wrap",marginBottom:8 }}>
                  {sources.map(src => {
                    const active = goalFundSource === src.id;
                    return (
                      <button key={src.id} onClick={() => setGoalFundSource(src.id)}
                        style={{ padding:"6px 10px",borderRadius:isRetro?0:99,fontSize:12,fontWeight:active?700:500,cursor:"pointer",
                          background:active?safeAccent:(isRetro?cardBg:subbg),
                          color:active?(isRetro?(dark?onAccent(safeAccent):RETRO_THEME.border):onAccent(safeAccent)):textMute,
                          border:isRetro?`2px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:`1px solid ${active?safeAccent:border}` }}>
                        {src.label}
                        {adding && <span className={mny} style={{ opacity:0.75,marginLeft:5 }}>₹{src.balance.toLocaleString("en-IN")}</span>}
                      </button>
                    );
                  })}
                </div>

                {adding && needed > 0 && (
                  <div style={{ display:"flex",gap:6,marginBottom:8,flexWrap:"wrap" }}>
                    {[500, 1000, 5000].filter(v => v <= needed).concat(needed).map((v, i) => (
                      <button key={`${v}-${i}`} onClick={() => setGoalFundAmt(String(v))}
                        style={{ ...btnSecondary,padding:"5px 10px",fontSize:12 }}>
                        {v === needed && i > 0 ? `All ₹${v.toLocaleString("en-IN")}` : `₹${v.toLocaleString("en-IN")}`}
                      </button>
                    ))}
                  </div>
                )}

                <div style={{ display:"flex",gap:8 }}>
                  <input type="number" inputMode="decimal" value={goalFundAmt} autoFocus
                    onChange={e => setGoalFundAmt(e.target.value)}
                    onKeyDown={e => { if(e.key==="Enter") (adding ? fundGoal : unfundGoal)(g.id, goalFundAmt, goalFundSource); }}
                    placeholder={adding ? `Up to ₹${needed.toLocaleString("en-IN")}` : `Up to ₹${saved.toLocaleString("en-IN")}`}
                    style={{ ...inputStyle,flex:1 }}/>
                  <button onClick={() => (adding ? fundGoal : unfundGoal)(g.id, goalFundAmt, goalFundSource)} style={btnPrimary}>
                    {adding ? "Set aside" : "Take out"}
                  </button>
                </div>
                <p style={{ margin:"6px 0 0",fontSize:10,color:textMute }}>
                  {adding
                    ? "Moves money out of the account and into savings, earmarked for this goal. Net worth doesn't change."
                    : "Returns the money to spendable balance."}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// MAIN APP
// ════════════════════════════════════════════════════════════════════════════
export default function App() {
  // ── Auth ──────────────────────────────────────────────────────────────────
  // Starts unlocked only when there's no PIN and you chose not to use one,
  // instead of asking to "set a PIN" on every single launch.
  const [unlocked, setUnlocked] = useState(() => !hasStoredPin() && storageGet(KEYS.PIN_SKIP, false) === true);

  // Fonts are loaded once into <head> (the <link> used to be re-rendered by
  // every screen).
  useEffect(() => {
    if (document.getElementById("myspendr-fonts")) return;
    const l = document.createElement("link");
    l.id = "myspendr-fonts"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Sora:wght@300;400;500;600;700&family=DM+Mono:wght@500&family=Racing+Sans+One&family=Space+Grotesk:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap";
    document.head.appendChild(l);
  }, []);

  // ── Today / clock ─────────────────────────────────────────────────────────
  const [today, setToday] = useState(() => getTodayIST());
  useEffect(() => {
    // FIX: schedule() returned the new timer id but the recursive call inside
    // discarded it, so cleanup only ever cancelled the very first timeout -
    // every rollover after that leaked a timer that kept calling setToday.
    let timer = null;
    function schedule() {
      const ms = msUntilMidnightIST();
      timer = setTimeout(() => { setToday(getTodayIST()); schedule(); }, ms + 500);
    }
    schedule();
    return () => clearTimeout(timer);
  }, []);

  // Re-lock after 3 min in background
  const hiddenAt = useRef(null);
  useEffect(() => {
    function onVis() {
      if (document.hidden) { hiddenAt.current = Date.now(); }
      else {
        if (hasStoredPin() && hiddenAt.current && Date.now() - hiddenAt.current > 3*60*1000) setUnlocked(false);
        hiddenAt.current = null;
        setToday(getTodayIST());
      }
    }
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // ── Theme / accent ────────────────────────────────────────────────────────
  // 2.0 "Black Card" is the default style. The first time 2.0 opens, anyone
  // on 1.0 Classic is moved to it (in dark, its home look) once; Retro users
  // keep Retro. After that the choice in Settings → App style is respected.
  const [dark, setDark] = useState(() => {
    if (!storageGet(KEYS.THEME2_SEEN, false) && storageGet(KEYS.THEME_STYLE, "classic") !== "retro") return true;
    return storageGet(KEYS.THEME, "light") === "dark";
  });
  const [themeStyle, setThemeStyle] = useState(() => {
    const s = storageGet(KEYS.THEME_STYLE, null);
    if (s === "retro") return "retro";
    if (s === "classic" && storageGet(KEYS.THEME2_SEEN, false)) return "classic";
    return "luxe";
  }); // "luxe" (2.0) | "classic" (1.0) | "retro"
  useEffect(() => { storageSet(KEYS.THEME2_SEEN, true); }, []);
  const isRetro = themeStyle === "retro";
  const isLuxe = themeStyle === "luxe";
  const homeV2 = isLuxe || isRetro;   // Retro shares the 2.0 Home layout
  const LX = dark ? LUXE.dark : LUXE.light;
  THEME_RUNTIME.luxe = isLuxe;
  // In 2.0 the accent follows your net worth tier (bronze / silver / gold).
  const [accentTier, setAccentTier] = useState(() => { const t = asObject(storageGet(KEYS.TIER, {})).tier; return TIER_ORDER.includes(t) ? t : "silver"; });
  const accent = isRetro ? (dark?TIERS[accentTier].accentDark:RETRO_THEME.orange) : isLuxe ? (dark ? TIERS[accentTier].accentDark : TIERS[accentTier].accentLight) : (dark ? ACCENT_CLASSIC.dark : ACCENT_CLASSIC.light);
  // The bottom bar (active tab and Add button) wears your tier colour in every style.
  const retroLine = dark ? RETRO_THEME_DARK.border : RETRO_THEME.border;
  const navAccent = isLuxe ? accent : (dark ? TIERS[accentTier].accentDark : TIERS[accentTier].accentLight);
  RETRO_RUNTIME.ink = dark ? TIERS[accentTier].accentDark : "#0E1C54";

  useEffect(() => { storageSetDebounced(KEYS.THEME, dark?"dark":"light"); }, [dark]);
  useEffect(() => { storageSet(KEYS.THEME_STYLE, themeStyle); }, [themeStyle]);
  // Dark mode and Retro theme are independent toggles now - Retro no longer
  // forces itself back to light when Dark mode is on.

  // ── Simple mode ───────────────────────────────────────────────────────────

  // Simple mode is a single page - make sure we aren't left stranded on a tab
  // that is no longer reachable when it gets switched on.

  // ── Privacy mode (hide balance/net worth/cash figures) ─────────────────────
  // "Hide amounts when the app opens" (on by default): amounts start hidden on
  // every launch; the eye button or holding a card shows them.
  const [hideOnOpen, setHideOnOpen] = useState(() => storageGet(KEYS.HIDE_ON_OPEN, true) !== false);
  useEffect(() => { storageSet(KEYS.HIDE_ON_OPEN, hideOnOpen); }, [hideOnOpen]);
  const [hideAmounts, setHideAmounts] = useState(() => storageGet(KEYS.HIDE_ON_OPEN, true) !== false ? true : storageGet(KEYS.PRIVACY, true));
  const [peeking, setPeeking] = useState(false);
  const peekTimer = useRef(null);
  function peek() { setPeeking(true); clearTimeout(peekTimer.current); peekTimer.current = setTimeout(() => setPeeking(false), 10000); }
  useEffect(() => () => clearTimeout(peekTimer.current), []);
  useEffect(() => { storageSet(KEYS.PRIVACY, hideAmounts); }, [hideAmounts]);
  const amountsHidden = hideAmounts && !peeking;
  const mny = amountsHidden ? "mny-mask" : undefined;

  // ── Core data ─────────────────────────────────────────────────────────────
  const [expenses, setExpenses] = useState(() => sanitizeExpenses(storageGet(KEYS.EXPENSES, [])));
  // FIX: budget stored as number, not string
  const [budget, setBudget] = useState(() => Math.max(0, asNumber(storageGet(KEYS.BUDGET, 0), 0)));
  const [categories, setCategories] = useState(() => {
    let p = sanitizeCategories(storageGet(KEYS.CATEGORIES, DEFAULT_CATEGORIES), CAT_PALETTE.length);
    if (p.length === 0) p = sanitizeCategories(DEFAULT_CATEGORIES, CAT_PALETTE.length);
    // Ensure an "Others" catch-all always exists (needed for category deletion)
    if (!p.find(c => c.name==="Others")) p = [...p, { name:"Others", colorIdx: p.length%CAT_PALETTE.length, excludeFromBudget:false }];
    return sortCategories(p);
  });
  // No-spend days. First run on this version: days the old streak counted that
  // have no expenses (and weren't freeze days) become no-spend days.
  const [noSpendDays, setNoSpendDays] = useState(() => {
    const saved = storageGet(KEYS.NOSPEND, null);
    if (Array.isArray(saved)) return [...new Set(saved.filter(isDateStr))].sort();
    const old = sanitizeStreak(storageGet(KEYS.STREAK, EMPTY_STREAK));
    const used = new Set(asArray(asObject(storageGet(KEYS.SHIELD, null)).usedDates));
    const spentOn = new Set(asArray(storageGet(KEYS.EXPENSES, [])).map(e => e && e.date));
    return old.loggedDates.filter(d => isDateStr(d) && !spentOn.has(d) && !used.has(d)).sort();
  });
  const legacyBest = useMemo(() => sanitizeStreak(storageGet(KEYS.STREAK, EMPTY_STREAK)).longestStreak || 0, []);
  const [recurring, setRecurring] = useState(() => sanitizeRecurring(storageGet(KEYS.RECURRING, [])));
  const [pot, setPot] = useState(() => sanitizePot(storageGet(KEYS.POT, DEFAULT_POT), DEFAULT_POT));
  const [banks, setBanks] = useState(() => sanitizeBanks(storageGet(KEYS.BANKS, null)));
  const [dismissedMap, setDismissedMap] = useState(() => asObject(storageGet(KEYS.DISMISS, {})));
  const [notifEnabled, setNotifEnabled] = useState(() => storageGet(KEYS.NOTIF, false));
  const [userName, setUserName] = useState(() => storageGet(KEYS.USER, ""));
  const [avatarId, setAvatarId] = useState(() => storageGet(KEYS.AVATAR, "initials"));
  const [notifLog, setNotifLog] = useState(() => asArray(storageGet(KEYS.NOTIF_LOG, [])));
  const [goals, setGoals] = useState(() => sanitizeGoals(storageGet(KEYS.GOALS, [])));

  // Persist all core data
  useEffect(() => { storageSetDebounced(KEYS.EXPENSES, expenses); }, [expenses]);
  useEffect(() => { storageSetDebounced(KEYS.BUDGET, budget); }, [budget]);
  useEffect(() => { storageSetDebounced(KEYS.CATEGORIES, categories); }, [categories]);
  useEffect(() => { storageSet(KEYS.NOSPEND, noSpendDays); }, [noSpendDays]);
  useEffect(() => { storageSetDebounced(KEYS.RECURRING, recurring); }, [recurring]);
  useEffect(() => { storageSetDebounced(KEYS.POT, pot); }, [pot]);
  useEffect(() => { storageSetDebounced(KEYS.BANKS, banks); }, [banks]);
  useEffect(() => { storageSetDebounced(KEYS.DISMISS, dismissedMap); }, [dismissedMap]);
  useEffect(() => { storageSet(KEYS.NOTIF, notifEnabled); }, [notifEnabled]);
  useEffect(() => { storageSet(KEYS.USER, userName); }, [userName]);
  useEffect(() => { storageSet(KEYS.AVATAR, avatarId); }, [avatarId]);
  useEffect(() => { storageSetDebounced(KEYS.NOTIF_LOG, notifLog); }, [notifLog]);
  useEffect(() => { storageSetDebounced(KEYS.GOALS, goals); }, [goals]);

  // ── Form state (Add Expense) ──────────────────────────────────────────────
  const [amount, setAmount] = useState("");
  const [amountShake, setAmountShake] = useState(false);
  const [selCat, setSelCat] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => getTodayIST());
  // Travel mode: a global on/off switch (not tied to the form) — while active,
  // every expense saved gets tagged with the trip name, until turned off.
  // Persists across refreshes since it's just another localStorage key.
  const [travelMode, setTravelMode] = useState(() => {
    const saved = storageGet(KEYS.TRAVEL_MODE, { active:false, tripName:"", currency:"USD", rate:83, fxAuto:true });
    return (saved && typeof saved === "object")
      ? { active:!!saved.active, tripName:String(saved.tripName||""), currency:CURRENCIES.some(c=>c.code===saved.currency)?saved.currency:"USD", rate:Math.max(0, Number(saved.rate)||83), fxAuto: saved.fxAuto !== false }
      : { active:false, tripName:"", currency:"USD", rate:83, fxAuto:true };
  });
  useEffect(() => { storageSetDebounced(KEYS.TRAVEL_MODE, travelMode); }, [travelMode]);
  // ── Live FX rate fetch (Travel mode) ─────────────────────────────────────
  // Auto-fetches the official rate for the trip currency ON THE DATE the
  // expense is being entered for (not always "today"), so backdated trip
  // expenses get the rate that actually applied that day. Result is written
  // into travelMode.rate, which is what saveExpense()
  // already read - so the rest of the FX pipeline needed no changes.
  const [fxStatus, setFxStatus] = useState({ state:"idle", currency:null, date:null, error:null });
  const fxCacheRef = useRef({}); // "CUR_YYYY-MM-DD" -> rate, avoids refetching on every keystroke elsewhere
  const [fxRefreshNonce, setFxRefreshNonce] = useState(0); // bump to force a refetch (cache already cleared by caller)
  useEffect(() => {
    if (!travelMode.active) return;
    const currency = travelMode.currency;
    // Local currency: no conversion needed, rate is fixed at 1 and there's
    // nothing to fetch. Handle this before the fxAuto check so switching to
    // INR always locks the rate, regardless of the live/manual toggle.
    if (currency === "INR") {
      setFxStatus({ state:"ok", currency, date, error:null });
      setTravelMode(tm => (tm.currency==="INR" && tm.rate!==1) ? { ...tm, rate:1 } : tm);
      return;
    }
    if (!travelMode.fxAuto) return;
    if (!FRANKFURTER_SUPPORTED.has(currency)) {
      setFxStatus({ state:"unsupported", currency, date, error:`No live rate source for ${currency} — enter it manually.` });
      // Switch the field back to manual so it isn't stuck disabled/empty.
      setTravelMode(tm => (tm.currency===currency && tm.fxAuto) ? { ...tm, fxAuto:false } : tm);
      return;
    }
    const cacheKey = `${currency}_${date}`;
    const cached = fxCacheRef.current[cacheKey];
    if (cached != null) {
      setFxStatus({ state:"ok", currency, date, error:null });
      setTravelMode(tm => (tm.currency===currency && tm.fxAuto) ? { ...tm, rate: cached } : tm);
      return;
    }
    let cancelled = false;
    setFxStatus({ state:"loading", currency, date, error:null });
    fetchLiveFxRate(currency, date, today)
      .then(rate => {
        if (cancelled) return;
        const rounded = Math.round(rate * 10000) / 10000;
        fxCacheRef.current[cacheKey] = rounded;
        setFxStatus({ state:"ok", currency, date, error:null });
        // Re-check fxAuto/currency at write time - the effect can resolve after
        // the user has already switched currency or flipped back to manual.
        setTravelMode(tm => (tm.currency===currency && tm.fxAuto) ? { ...tm, rate: rounded } : tm);
      })
      .catch(() => {
        if (cancelled) return;
        setFxStatus({ state:"error", currency, date, error:"Couldn't fetch a live rate — using the last known rate. You can edit it manually." });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [travelMode.active, travelMode.fxAuto, travelMode.currency, date, today, fxRefreshNonce]);
  const [editingId, setEditingId] = useState(null);
  // FIX: `date` was seeded once at mount and never refreshed, so if the app was
  // left open across midnight every new expense silently got yesterday's date.
  const prevTodayRef = useRef(today);
  useEffect(() => {
    if (prevTodayRef.current !== today) {
      // only move the field if the user hadn't deliberately back-dated it
      setDate(d => (d === prevTodayRef.current ? today : d));
      prevTodayRef.current = today;
    }
  }, [today]);
  // FIX: this used to re-read KEYS.BANKS from storage independently of the
  // `banks` state, so the two could disagree. Derive it from state instead.
  const [paySource, setPaySource] = useState(() => {
    const def = banks.find(b => b.isDefault) || banks[0];
    return def ? `bank:${def.id}` : "cash";
  });
  const [showBankManager, setShowBankManager] = useState(false);
  const [bankFormName, setBankFormName] = useState("");
  const [bankFormLast4, setBankFormLast4] = useState("");
  const [bankFormFinish, setBankFormFinish] = useState("");
  const [bankFormBalance, setBankFormBalance] = useState("");
  const [bankEditId, setBankEditId] = useState(null);
  const [budgetInput, setBudgetInput] = useState("");
  const [editingBudget, setEditingBudget] = useState(false);
  const [catDeleteConfirm, setCatDeleteConfirm] = useState(null);
  const [showCatManager, setShowCatManager] = useState(false);
  const [catFilter, setCatFilter] = useState("all");
  const [catSearch, setCatSearch] = useState("");
  const [editCat, setEditCat] = useState(null);      // the category being edited in the sheet
  const [catPickerOpen, setCatPickerOpen] = useState(false);
  const [catPickerQuery, setCatPickerQuery] = useState("");

  // ── Split with Friends (kept separate from Expenses) ────────────────────
  const [friends, setFriends] = useState(() => asArray(storageGet(KEYS.FRIENDS, [])).filter(f => f && typeof f.name === "string"));
  const [splits, setSplits] = useState(() => asArray(storageGet(KEYS.SPLITS, [])).filter(s => s && typeof s === "object"));
  useEffect(() => { storageSetDebounced(KEYS.FRIENDS, friends); }, [friends]);
  useEffect(() => { storageSetDebounced(KEYS.SPLITS, splits); }, [splits]);
  const newFriendInputRef = useRef(null);
  const [splitTitle, setSplitTitle] = useState(""); // the split "topic", e.g. a whole day out or trip
  const [splitItems, setSplitItems] = useState([]); // draft line-item expenses for the topic being built
  const [splitEditingItemId, setSplitEditingItemId] = useState(null); // item being edited, or null when adding new
  const [itemAmount, setItemAmount] = useState("");
  const [itemNote, setItemNote] = useState("");
  const [itemPaidBy, setItemPaidBy] = useState("me"); // "me" or a friend id
  const [itemParticipantIds, setItemParticipantIds] = useState([]); // who this one expense is split between — including "me"/payer or not is just whether they're checked here
  const [splitResult, setSplitResult] = useState(null); // computed settlement for last saved/preview split
  const [friendDeleteConfirm, setFriendDeleteConfirm] = useState(null);
  const [splitDeleteConfirm, setSplitDeleteConfirm] = useState(null);
  // Set when "Log my share" pre-fills the Add form from a saved split.
  const [pendingSplitLog, setPendingSplitLog] = useState(null);

  // ── UI state ──────────────────────────────────────────────────────────────
  const [toast, setToast] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null); // { items: [] } — everything deleted in the current undo window
  const [nwDraft, setNwDraft] = useState({});                // un-saved edits to Savings / Investments
  const [dupWarning, setDupWarning] = useState(false); // true when a same-day/category/amount duplicate was found
  const [tab, setTab] = useState("home");
  const [billsSubTab, setBillsSubTab] = useState("recurring"); // "recurring" | "loans"
  const [drillCat, setDrillCat] = useState(null);
  const [catDropdownOpen, setCatDropdownOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [modesOpen, setModesOpen] = useState(false);
  const [themesOpen, setThemesOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  // EMI state (also owned by EmiTab - we mirror here for notifications)
  const [emis, setEmis] = useState(() => sanitizeEmis(storageGet(KEYS.EMI, [])));
  useEffect(() => { storageSetDebounced(KEYS.EMI, emis); }, [emis]);

  // ── Credit cards ──────────────────────────────────────────────────────────
  const [cards, setCards] = useState(() => sanitizeCards(storageGet(KEYS.CARDS, [])));
  useEffect(() => { storageSetDebounced(KEYS.CARDS, cards); }, [cards]);
  // Set by a reminder's "Pay" so the Cards tab opens with that card's pay panel.
  const [focusCardId, setFocusCardId] = useState(null);

  // ── Activity log, transfers, onboarding, backups, UPI ────────────────────
  const [activity, setActivity] = useState(() => sanitizeActivity(storageGet(KEYS.ACTIVITY, [])));
  useEffect(() => { storageSetDebounced(KEYS.ACTIVITY, activity); }, [activity]);
  const [activityLimit, setActivityLimit] = useState(15);
  const [xfer, setXfer] = useState({ mode:null, from:"", to:"", amt:"", note:"" });
  const [showImport, setShowImport] = useState(false);
  const [onboardDone, setOnboardDone] = useState(() => storageGet(KEYS.ONBOARD, false) === true);
  useEffect(() => { storageSet(KEYS.ONBOARD, onboardDone); }, [onboardDone]);
  const [ob, setOb] = useState({ name:"", bank:"", bal:"", cash:"", salary:"", day:"", budget:"" });
  const [backupMeta, setBackupMeta] = useState(() => asObject(storageGet(KEYS.BACKUP_META, {})));
  useEffect(() => { storageSet(KEYS.BACKUP_META, backupMeta); }, [backupMeta]);
  const [myUpi, setMyUpi] = useState(() => { const v = storageGet(KEYS.MY_UPI, ""); return typeof v === "string" ? v : ""; });
  useEffect(() => { storageSet(KEYS.MY_UPI, myUpi); }, [myUpi]);
  // If the selected pay source is a card that has since been removed, fall
  // back to the default bank so the next expense doesn't go nowhere.
  useEffect(() => {
    if (isCardSource(paySource) && !cards.some(c => `card:${c.id}` === paySource)) {
      const def = banks.find(b => b.isDefault) || banks[0];
      setPaySource(def ? `bank:${def.id}` : "cash");
    }
  }, [cards, paySource, banks]);

  // ── Recurring form ────────────────────────────────────────────────────────
  const [rName, setRName] = useState("");
  const [rAmount, setRAmount] = useState("");
  const [rCat, setRCat] = useState("");
  const [rFreq, setRFreq] = useState("Monthly");
  const [rDueDate, setRDueDate] = useState(() => getTodayIST());
  const [rEditId, setREditId] = useState(null);
  const [showRForm, setShowRForm] = useState(false);

  // ── Pot / income form ─────────────────────────────────────────────────────
  const [potSection, setPotSection] = useState("usable");
  const [cashAdj, setCashAdj] = useState(""); const [cashMode, setCashMode] = useState(null);
  const [bankAdj, setBankAdj] = useState(""); const [bankMode, setBankMode] = useState(null);
  const [showIncomeForm, setShowIncomeForm] = useState(false);
  const [incName, setIncName] = useState(""); const [incAmt, setIncAmt] = useState(""); const [incFreq, setIncFreq] = useState("Monthly"); const [incEditId, setIncEditId] = useState(null); const [incAutoDay, setIncAutoDay] = useState("");
  const [showExtraForm, setShowExtraForm] = useState(false);
  const [extraLabel, setExtraLabel] = useState(""); const [extraAmt, setExtraAmt] = useState(""); const [extraDate, setExtraDate] = useState(() => getTodayIST());

  // ── Goals form ────────────────────────────────────────────────────────────
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [goalName, setGoalName] = useState(""); const [goalTarget, setGoalTarget] = useState(""); const [goalDeadline, setGoalDeadline] = useState(""); const [goalEditId, setGoalEditId] = useState(null);
  // Which goal has its "set money aside" panel open, and the pending amount.
  const [goalFundId, setGoalFundId] = useState(null);
  const [goalFundAmt, setGoalFundAmt] = useState("");
  const [goalFundMode, setGoalFundMode] = useState("add"); // "add" | "withdraw"
  const [goalFundSource, setGoalFundSource] = useState("bank");

  // ── Seed defaults ─────────────────────────────────────────────────────────
  // Start the Add form on your most-used category from the last 90 days
  // (alphabetical order would otherwise always pre-select e.g. "Bills").
  useEffect(() => {
    if (selCat && categories.some(c => c.name === selCat)) return;
    if (categories.length === 0) return;
    const since = ymd(new Date(Date.now() - 90 * 86400000));
    const counts = {};
    expenses.forEach(e => { if (e.date >= since) counts[e.category] = (counts[e.category] || 0) + 1; });
    const top = categories.map(c => c.name).sort((a, b) => (counts[b] || 0) - (counts[a] || 0))[0];
    setSelCat(counts[top] ? top : categories[0].name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories]);
  useEffect(() => { if (!rCat && categories.length>0) setRCat(categories[0].name); }, [categories]);

  // ── Toast helper ──────────────────────────────────────────────────────────
  const toastTimer = useRef(null);
  function showToast(msg) {
    clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  }

  // ── Money movement by pay source ─────────────────────────────────────────
  // The one place that knows how a spend or refund hits each kind of source:
  // cash in hand, a bank account, or a credit card (where spending RAISES the
  // amount owed). Card sources must never reach deductBank/refundBank -
  // bankIndexFor falls back to the default bank for any id it doesn't
  // recognise, so a card spend would silently drain the bank instead.
  function chargeSource(src, amt) {
    const n = Number(amt) || 0;
    if (src === "cash") setPot(p => deductPot(p, "cash", n));
    else if (isCardSource(src)) {
      const id = src.slice(5);
      setCards(cs => cs.map(c => String(c.id) !== id ? c : { ...c, outstanding: round2((Number(c.outstanding)||0) + n) }));
    }
    else setBanks(b => deductBank(b, src || "bank", n));
  }
  function refundSource(src, amt) {
    const n = Number(amt) || 0;
    if (src === "cash") setPot(p => refundPot(p, "cash", n));
    else if (isCardSource(src)) {
      const id = src.slice(5);
      setCards(cs => cs.map(c => String(c.id) !== id ? c : { ...c, outstanding: round2(Math.max(0, (Number(c.outstanding)||0) - n)) }));
    }
    else setBanks(b => refundBank(b, src || "bank", n));
  }

  // Toast prefix when an expense pushes a category past 80% / 100% of its
  // monthly limit (and a reminder on every spend once it's over).
  function catBudgetNote(catName, addAmt, dateStr) {
    const cat = categories.find(c => c.name === catName);
    const lim = Number(cat?.limit) || 0;
    if (!lim || !isInCurrentMonth(dateStr)) return "";
    const before = expenses.filter(e => e.category === catName && isInCurrentMonth(e.date)).reduce((s, e) => s + e.amount, 0);
    const after = before + (Number(addAmt) || 0);
    const pct = Math.round((after / lim) * 100);
    if (after >= lim) return `${catName} over budget (${pct}%) · `;
    if (before < lim * 0.8 && after >= lim * 0.8) return `${catName} at ${pct}% of budget · `;
    return "";
  }

  // ── Activity log ──────────────────────────────────────────────────────────
  function logActivity(entry) {
    setActivity(p => [{ id:uid(), ts:Date.now(), date:today, from:"", to:"", note:"", ...entry, amount:round2(entry.amount) }, ...p].slice(0, 500));
  }
  // Human name for a pay source id ("bank:3" → "SBI") or a plain label.
  function sourceName(src) {
    if (!src) return "";
    if (src === "cash") return "Cash";
    if (isCardSource(src)) return cards.find(c => `card:${c.id}` === src)?.name || "Card (removed)";
    if (src.startsWith("bank:")) return banks.find(b => `bank:${b.id}` === src)?.name || "Bank (removed)";
    return src;
  }
  function sourceBalance(src) {
    if (src === "cash") return Number(pot.usableCash) || 0;
    const b = resolveBank(src, banks);
    return b ? Number(b.balance) || 0 : 0;
  }
  function activityText(a) {
    const from = sourceName(a.from), to = sourceName(a.to);
    const path = from && to ? `${from} → ${to}` : to ? `→ ${to}` : from ? `${from} →` : "";
    return `${ACTIVITY_META[a.kind]?.label || a.kind}${path ? " · " + path : ""}`;
  }

  // ── Transfers & money in ──────────────────────────────────────────────────
  function openXfer(mode) {
    if (xfer.mode === mode) { setXfer({ mode:null, from:"", to:"", amt:"", note:"" }); return; }
    const def = banks.find(b => b.isDefault) || banks[0];
    const defSrc = def ? `bank:${def.id}` : "cash";
    setXfer({ mode, from: mode === "transfer" ? defSrc : "", to: mode === "transfer" ? (defSrc === "cash" ? "" : "cash") : defSrc, amt:"", note:"" });
  }
  function submitXfer() {
    const amt = round2(Number(xfer.amt));
    if (!isValidAmount(amt)) { showToast("Enter an amount."); return; }
    if (xfer.mode === "transfer") {
      if (!xfer.from || !xfer.to || xfer.from === xfer.to) { showToast("Pick two different accounts."); return; }
      const avail = sourceBalance(xfer.from);
      if (amt > avail) { showToast(`Only ₹${avail.toLocaleString("en-IN")} in ${sourceName(xfer.from)}.`); return; }
      chargeSource(xfer.from, amt);
      refundSource(xfer.to, amt);
      logActivity({ kind:"transfer", from:xfer.from, to:xfer.to, amount:amt, note: xfer.note.trim() || (xfer.to === "cash" ? "ATM withdrawal" : "Transfer") });
      showToast(`₹${amt.toLocaleString("en-IN")} moved · ${sourceName(xfer.from)} → ${sourceName(xfer.to)}`);
    } else {
      if (!xfer.to) { showToast("Pick where the money arrived."); return; }
      // Refunds and cashback aren't income: they raise the balance (or lower a
      // card's dues) and are kept in the activity log, not in income totals.
      refundSource(xfer.to, amt);
      logActivity({ kind:"in", to:xfer.to, amount:amt, note: xfer.note.trim() || "Refund / cashback" });
      showToast(`₹${amt.toLocaleString("en-IN")} added to ${sourceName(xfer.to)}`);
    }
    setXfer({ mode:null, from:"", to:"", amt:"", note:"" });
  }

  // ── Refund against an expense ─────────────────────────────────────────────
  // Lowers the expense to what you actually spent and returns the money to
  // the account it was paid from (or lowers the card's dues).
  function refundExpense(item) {
    const max = Number(item.amount) || 0;
    if (max <= 0) { showToast("Nothing left to refund on this expense."); return; }
    const raw = window.prompt(`Refund amount for ${item.category}${item.note ? ` · ${item.note}` : ""} (up to ₹${max.toLocaleString("en-IN")})`, String(max));
    if (raw === null) return;
    const amt = round2(Number(String(raw).replace(/[,₹\s]/g, "")));
    if (!(amt > 0) || amt > max) { showToast(`Enter an amount between 1 and ${max.toLocaleString("en-IN")}.`); return; }
    const ratio = (max - amt) / max;
    setExpenses(p => p.map(e => e.id !== item.id ? e : {
      ...e,
      amount: round2(max - amt),
      refunded: round2((Number(e.refunded) || 0) + amt),
      fxAmount: e.fxCurrency ? round2((Number(e.fxAmount) || 0) * ratio) : e.fxAmount,
    }));
    refundSource(item.paySource || "bank", amt);
    logActivity({ kind:"refund", to: item.paySource || "bank", amount: amt, note: `${item.category}${item.note ? " · " + item.note : ""}` });
    showToast(`₹${amt.toLocaleString("en-IN")} refunded to ${sourceName(item.paySource || "bank") || "bank"}`);
  }

  // ── Statement import ──────────────────────────────────────────────────────
  function importStatement(list, { paySource: src, adjustBalance }) {
    if (!list.length) return;
    const rows = list.map(t => ({ id:uid(), amount:round2(t.amount), category:t.category, note:t.note, date:t.date, paySource:src, imported:true }));
    const total = round2(rows.reduce((s, r) => s + r.amount, 0));
    setExpenses(p => [...p, ...rows]);
    if (adjustBalance) chargeSource(src, total);
    logActivity({ kind:"import", from: adjustBalance ? src : "", amount: total, note: `${rows.length} expenses${adjustBalance ? "" : " · balance unchanged"}` });
    setShowImport(false);
    showToast(`Imported ${rows.length} expenses · ₹${total.toLocaleString("en-IN")}`);
  }

  // ── UPI ───────────────────────────────────────────────────────────────────
  function saveMyUpi(raw) {
    const v = String(raw || "").trim();
    if (v === myUpi) return;
    if (v && !UPI_RE.test(v)) { showToast("That doesn't look like a UPI ID (e.g. name@okhdfcbank)."); return; }
    setMyUpi(v);
    showToast(v ? "UPI ID saved" : "UPI ID removed");
  }
  function editFriendUpi(f) {
    const raw = window.prompt(`UPI ID for ${f.name} (leave empty to remove)`, f.upi || "");
    if (raw === null) return;
    const v = raw.trim();
    if (v && !UPI_RE.test(v)) { showToast("That doesn't look like a UPI ID."); return; }
    setFriends(p => p.map(x => x.id === f.id ? { ...x, upi: v } : x));
    showToast(v ? `Saved ${f.name}'s UPI ID` : "UPI ID removed");
  }
  async function shareUpiRequest(t, s) {
    const me = userName || "Me";
    const text = `Hi ${t.from}, please pay ₹${round2(t.amount).toLocaleString("en-IN")} for "${s.title}" — ${upiLink(myUpi, me, t.amount, s.title)}`;
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      showToast("Payment request copied — paste it in a chat");
    } catch (e) {
      if (e && e.name === "AbortError") return;
      window.prompt("Copy this payment request:", text);
    }
  }
  function upiActionFor(t, s) {
    const me = userName || "Me";
    const linkStyle = { fontSize:10,fontWeight:700,padding:"3px 8px",borderRadius:99,border:`1px solid ${accent}`,color:accent,background:"none",cursor:"pointer",textDecoration:"none",whiteSpace:"nowrap" };
    if (t.from === me) {
      const f = friends.find(x => x.name === t.to);
      if (f?.upi) return <a href={upiLink(f.upi, f.name, t.amount, s.title)} style={linkStyle}>Pay via UPI</a>;
    }
    if (t.to === me && myUpi) return <button onClick={() => shareUpiRequest(t, s)} style={linkStyle}>Request</button>;
    return null;
  }

  // ── First-run setup ───────────────────────────────────────────────────────
  function finishOnboarding() {
    const bal = Number(ob.bal) || 0, cash = Number(ob.cash) || 0, sal = Number(ob.salary) || 0, bud = Number(ob.budget) || 0;
    const day = Math.max(0, Math.min(28, Math.round(Number(ob.day) || 0)));
    if ([bal, cash, sal, bud].some(v => !Number.isFinite(v) || v < 0 || v > MAX_AMOUNT)) { showToast("Check the amounts — they need to be between 0 and 1,00,00,000."); return; }
    if (ob.name.trim()) setUserName(ob.name.trim());
    setBanks(b => b.map((bk, i) => (bk.isDefault || (i === 0 && !b.some(x => x.isDefault))) ? { ...bk, name: ob.bank.trim() || bk.name, balance: round2(bal) } : bk));
    setPot(p => {
      const monthKey = today.slice(0, 7);
      // The opening balance already includes this month's salary once payday
      // has passed, so it's marked as received instead of being added again.
      const credited = sal > 0 && (!day || Number(today.slice(8, 10)) >= day) ? [monthKey] : [];
      const incomes = sal > 0
        ? [{ id:uid(), label:"Salary", amount:sal, frequency:"Monthly", active:true, autoDay:day, creditedMonths:credited }]
        : (p.incomes || []).filter(i => Number(i.amount) > 0);
      return { ...p, usableCash: round2(cash), incomes };
    });
    if (bud > 0) setBudget(bud);
    tierQuietRef.current = true;
    setOnboardDone(true);
    showToast("All set! Add your first expense with the + button.");
  }

  // ── Category helpers ──────────────────────────────────────────────────────
  const { getCatStyle, getCatAccent } = useCategoryHelpers(categories, dark, isRetro);
  const catColorFor = idx => isRetro ? RETRO_CAT_PALETTE[idx % RETRO_CAT_PALETTE.length].text : (dark ? CAT_PALETTE[idx % CAT_PALETTE.length].darkText : CAT_PALETTE[idx % CAT_PALETTE.length].text);
  function CatTile({ name, size = 28, color, icon }) {
    const cat = categories.find(c => c.name === name) || { name: name || "Others" };
    const c = color || getCatAccent(cat.name);
    const d = icon !== undefined ? (CAT_GLYPHS[icon] || catGlyph({ name: cat.name })) : catGlyph(cat);
    return (
      <span aria-hidden="true" style={{ width:size,height:size,borderRadius:isRetro?0:Math.round(size * 0.3),background:`${c}22`,border:`1px solid ${c}44`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,boxSizing:"border-box" }}>
        <Glyph d={d} color={c} size={Math.round(size * 0.5)}/>
      </span>
    );
  }

  // ── Streak ────────────────────────────────────────────────────────────────
  const streakInfo = useMemo(() => computeStreak(new Set(expenses.map(e => e.date)), new Set(noSpendDays), today), [expenses, noSpendDays, today]);
  const bestStreak = Math.max(legacyBest, streakInfo.longest);
  const yesterdayStr = useMemo(() => addDaysStr(today, -1), [today]);
  const hourIST = nowIST().getHours();
  const NO_SPEND_FROM = 19;   // 7 pm: today can be marked no-spend from here
  // An expense always wins: a no-spend mark on a day that now has spends goes.
  useEffect(() => {
    const spentOn = new Set(expenses.map(e => e.date));
    setNoSpendDays(p => p.some(d => spentOn.has(d)) ? p.filter(d => !spentOn.has(d)) : p);
  }, [expenses]);
  function markNoSpend(d) {
    if (!isDateStr(d) || d > today) return;
    if (expenses.some(e => e.date === d)) { showToast("That day already has spends."); return; }
    if (d === today && nowIST().getHours() < NO_SPEND_FROM) { showToast("You can mark today as no-spend from 7 pm."); return; }
    setNoSpendDays(p => p.includes(d) ? p : [...p, d].sort());
    showToast(d === today ? "Today marked as no-spend" : `${formatDate(d)} marked as no-spend`);
  }
  function unmarkNoSpend(d) { setNoSpendDays(p => p.filter(x => x !== d)); showToast("No-spend mark removed"); }
  function addSpendsFor(d) { setDate(d); setTab("scanvoice"); window.scrollTo({ top:0, behavior:"smooth" }); showToast(`Adding for ${formatDate(d)}`); }
  const [showStreakSheet, setShowStreakSheet] = useState(false);
  // What to nudge about: tonight's empty day, or an empty yesterday you can still fix.
  const streakNudge = !streakInfo.todayLogged && hourIST >= NO_SPEND_FROM ? "today"
    : (streakInfo.status[yesterdayStr] === "missed" || streakInfo.status[yesterdayStr] === "shielded") ? "yesterday" : null;

  // ── Period selector state (Expenses tab) ─────────────────────────────────
  // Compute currentYM inline so useState initializer can use it directly
  const currentYM = (() => {
    const d = nowIST();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
  })();

  const [viewMonth, setViewMonth] = useState(() => {
    const d = nowIST();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
  });
  const [viewDay,   setViewDay]   = useState("all");

  // Reset day when month changes
  useEffect(() => { setViewDay("all"); }, [viewMonth]);

  // All distinct "YYYY-MM" months that have expenses, newest first
  const availableMonths = useMemo(() => {
    const set = new Set(expenses.filter(e => typeof e.date === "string").map(e => e.date.slice(0,7)));
    // Always include current month even if empty
    set.add(currentYM);
    return [...set].sort((a,b) => b.localeCompare(a));
  }, [expenses, currentYM]);

  // Expenses filtered to selected month
  const monthExpenses = useMemo(() => {
    if (viewMonth === "all") return expenses;
    return expenses.filter(e => e.date.startsWith(viewMonth));
  }, [expenses, viewMonth]);

  // Expenses filtered to selected month + optional day
  const periodExpenses = useMemo(() => {
    if (viewDay === "all") return monthExpenses;
    return monthExpenses.filter(e => e.date === viewDay);
  }, [monthExpenses, viewDay]);

  // All distinct days in the selected month that have expenses
  const availableDays = useMemo(() => {
    const set = new Set(monthExpenses.map(e => e.date));
    return [...set].sort((a,b) => b.localeCompare(a));
  }, [monthExpenses]);

  // ── Search / filter (Expenses tab) ──────────────────────────────────────────
  const [expenseQuery, setExpenseQuery] = useState("");
  const [filterCat, setFilterCat] = useState("all");
  const [filterMin, setFilterMin] = useState("");
  const [filterMax, setFilterMax] = useState("");
  const [showExpenseFilters, setShowExpenseFilters] = useState(false);
  const [searchAllMonths, setSearchAllMonths] = useState(false);
  const expenseFiltersActive = expenseQuery.trim()!=="" || filterCat!=="all" || filterMin!=="" || filterMax!=="";
  function clearExpenseFilters() { setExpenseQuery(""); setFilterCat("all"); setFilterMin(""); setFilterMax(""); }

  // Search + filter applied on top of the month/day period, so the summary
  // strip, category donut, and list all stay in sync with each other.
  const searchedExpenses = useMemo(() => {
    const q = expenseQuery.trim().toLowerCase();
    const min = filterMin!=="" ? Number(filterMin) : null;
    const max = filterMax!=="" ? Number(filterMax) : null;
    // With "All months" on, an active search looks through every month.
    const base = searchAllMonths && (q || filterCat!=="all" || min!=null || max!=null) ? expenses : periodExpenses;
    return base.filter(e => {
      if (q && !((e.note||"").toLowerCase().includes(q) || (e.category||"").toLowerCase().includes(q) || (e.trip||"").toLowerCase().includes(q))) return false;
      if (filterCat!=="all" && e.category!==filterCat) return false;
      if (min!=null && e.amount<min) return false;
      if (max!=null && e.amount>max) return false;
      return true;
    });
  }, [periodExpenses, expenses, searchAllMonths, expenseQuery, filterCat, filterMin, filterMax]);

  // ── Derived / memoised ────────────────────────────────────────────────────
  // catTotals scoped to the selected period
  const catTotals = useMemo(() =>
    searchedExpenses.reduce((acc,e) => { acc[e.category]=(acc[e.category]||0)+e.amount; return acc; }, {}),
  [searchedExpenses]);

  const { grouped, dailyTotal } = useMemo(() => groupByDate(searchedExpenses), [searchedExpenses]);

  // ── Trips ─────────────────────────────────────────────────────────────────
  // Totals across ALL expenses (not just the selected month) since a trip can
  // span a date range unrelated to the calendar month currently being viewed.
  const tripTotals = useMemo(() => {
    const map = {};
    expenses.forEach(e => { if (e.trip) map[e.trip] = (map[e.trip]||0) + (Number(e.amount)||0); });
    return map;
  }, [expenses]);
  const tripNames = useMemo(() => Object.keys(tripTotals).sort((a,b) => tripTotals[b]-tripTotals[a]), [tripTotals]);
  // The trip currently active in the header toggle (even if switched off, this
  // is still used to filter the decluttered travel view while it's on).
  const activeTripLabel = travelMode.tripName.trim() || "Trip";
  const activeTripExpenses = useMemo(() =>
    expenses.filter(e => e.trip === activeTripLabel),
  [expenses, activeTripLabel]);
  const activeTripTotal = useMemo(() =>
    activeTripExpenses.reduce((s,e) => s + (Number(e.amount)||0), 0),
  [activeTripExpenses]);
  // Foreign-currency total for the trip card - only sums entries tagged with
  // the trip's current currency, so switching currency mid-trip doesn't mix
  // e.g. USD and EUR into one misleading number.
  const activeTripFxTotal = useMemo(() =>
    activeTripExpenses.filter(e => e.fxCurrency === travelMode.currency).reduce((s,e) => s + (Number(e.fxAmount)||0), 0),
  [activeTripExpenses, travelMode.currency]);
  const { grouped: tripGrouped, dailyTotal: tripDailyTotal } = useMemo(() => groupByDate(activeTripExpenses), [activeTripExpenses]);

  // FIX: monthly total now uses only current-month expenses, excluding gift/transfer categories
  const excludedCats = useMemo(() => categories.filter(c => c.excludeFromBudget).map(c => c.name), [categories]);
  const spentToday = useMemo(() => expenses.filter(e => e.date === today && !excludedCats.includes(e.category)).reduce((s, e) => s + (Number(e.amount) || 0), 0), [expenses, today, excludedCats]);
  // `today` looks unused to eslint, but computeMonthlyTotal calls
  // isInCurrentMonth() -> nowIST() internally, so `today` is what re-runs this
  // at the midnight rollover. Same applies to the memos below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const monthlyTotal = useMemo(() => computeMonthlyTotal(expenses, excludedCats), [expenses, excludedCats, today]);

  // FIX: budget bar compares against monthly spend, not all-time
  const spent = monthlyTotal;
  const remaining = budget - spent;
  const percentUsed = budget > 0 ? Math.min((spent/budget)*100, 100) : 0;

  const recurringMonthly = useMemo(() =>
    recurring.filter(r => !r.paused).reduce((s,r) => s + toMonthlyAmount(r.amount, r.frequency), 0),
  [recurring]);

  // Per-category monthly limits (this month's spend vs limit).
  const catLimitRows = useMemo(() => categories
    .filter(c => Number(c.limit) > 0)
    .map(c => {
      const spent = expenses.filter(e => e.category === c.name && isInCurrentMonth(e.date)).reduce((s, e) => s + e.amount, 0);
      return { name: c.name, limit: Number(c.limit), spent, pct: Math.round((spent / Number(c.limit)) * 100) };
    })
    .sort((a, b) => b.pct - a.pct),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [categories, expenses, today]);

  // Spends that look like an untracked monthly bill: same note + category in
  // 3+ different months, amounts within 15% of each other.
  const recurringSuggestions = useMemo(() => {
    const groups = {};
    expenses.forEach(e => {
      const note = (e.note || "").trim().toLowerCase().replace(/\s+/g, " ");
      if (note.length < 3) return;
      if (/\((monthly|weekly|yearly)\)$/.test(note) || / emi$/.test(note) || note.startsWith("split:")) return;  // already a bill/loan/split
      const key = `${note}\u0001${e.category}`;
      (groups[key] = groups[key] || []).push(e);
    });
    const existing = new Set(recurring.map(r => r.name.trim().toLowerCase()));
    const out = [];
    Object.entries(groups).forEach(([key, list]) => {
      const months = new Set(list.map(e => e.date.slice(0, 7)));
      if (months.size < 3) return;
      const avg = list.reduce((s, e) => s + e.amount, 0) / list.length;
      if (list.some(e => Math.abs(e.amount - avg) > avg * 0.15)) return;
      const [note, category] = key.split("\u0001");
      if (existing.has(note) || dismissedMap[`sugg:${key}`]) return;
      const latest = [...list].sort((a, b) => b.date.localeCompare(a.date))[0];
      out.push({ key, name: latest.note.trim(), category, amount: Math.round(avg), lastDate: latest.date, months: months.size });
    });
    return out.sort((a, b) => b.months - a.months).slice(0, 5);
  }, [expenses, recurring, dismissedMap]);

  const monthlyIncome = useMemo(() =>
    (pot.incomes||[]).filter(i => i.active).reduce((s,i) => s + toMonthlyAmount(i.amount, i.frequency), 0),
  [pot.incomes]);

  const allocatedToGoals = useMemo(() => totalAllocated(goals), [goals]);
  const unallocatedSavings = Math.max(0, (Number(pot.savings)||0) - allocatedToGoals);

  const totalBankBalance = banks.reduce((s,b) => s+(Number(b.balance)||0), 0);
  const usableTotal = (Number(pot.usableCash)||0) + totalBankBalance;
  // Card dues are money already spent but not yet paid - a liability.
  const cardDues = cards.reduce((s,c) => s + (Number(c.outstanding)||0), 0);
  const netWorthTotal = usableTotal + (Number(pot.savings)||0) + (Number(pot.investments)||0) - cardDues;
  const [nwHistory, setNwHistory] = useState(() => asObject(storageGet(KEYS.NW_HISTORY, {})));
  useEffect(() => { storageSetDebounced(KEYS.NW_HISTORY, nwHistory); }, [nwHistory]);
  useEffect(() => {
    const key = today.slice(0, 7), v = Math.round(netWorthTotal);
    setNwHistory(h => {
      if (h[key] === v) return h;
      const n = { ...h, [key]: v };
      const ks = Object.keys(n).sort();
      while (ks.length > 36) delete n[ks.shift()];
      return n;
    });
  }, [netWorthTotal, today]);

  // ── Net worth tier ────────────────────────────────────────────────────────
  // `event` is the latest move between tiers, shown on Home until dismissed.
  const [tierState, setTierState] = useState(() => {
    const t = asObject(storageGet(KEYS.TIER, {}));
    const ok = x => TIER_ORDER.includes(x);
    const ev = t.event && ok(t.event.from) && ok(t.event.to) && (t.event.type === "up" || t.event.type === "down") ? t.event : null;
    return { tier: ok(t.tier) ? t.tier : null, event: ev };
  });
  useEffect(() => { storageSet(KEYS.TIER, tierState); }, [tierState]);
  // Set by first-run setup so entering your opening balances doesn't trigger
  // a "you moved up a tier" card.
  const tierQuietRef = useRef(false);
  useEffect(() => {
    setTierState(s => {
      const next = nextTier(s.tier, netWorthTotal);
      if (!s.tier || tierQuietRef.current) { tierQuietRef.current = false; return next === s.tier ? s : { ...s, tier: next }; }  // first run: no announcement
      if (next === s.tier) return s;
      const up = TIER_ORDER.indexOf(next) > TIER_ORDER.indexOf(s.tier);
      return { tier: next, event: { type: up ? "up" : "down", from: s.tier, to: next, at: Date.now(), nw: Math.round(netWorthTotal) } };
    });
  }, [netWorthTotal]);
  const tier = tierState.tier || tierFor(netWorthTotal);
  useEffect(() => { if (tier !== accentTier) setAccentTier(tier); }, [tier, accentTier]);
  function dismissTierEvent() { setTierState(s => ({ ...s, event: null })); }

  const extrasThisMonth = useMemo(() =>
    (pot.extras||[]).filter(e => isInCurrentMonth(e.date)).reduce((s,e) => s+e.amount, 0),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [pot.extras, today]);

  const totalIn = monthlyIncome + extrasThisMonth;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const daysElapsed = useMemo(() => Math.max(1, nowIST().getDate()), [today]);
  const dailyAvg = daysElapsed > 0 ? Math.round(monthlyTotal/daysElapsed) : 0;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trendData = useMemo(() => buildTrendData(expenses), [expenses, today]);
  // topCategory uses all-time totals, not the period-filtered catTotals
  const allTimeCatTotals = useMemo(() =>
    expenses.reduce((acc,e) => { acc[e.category]=(acc[e.category]||0)+e.amount; return acc; }, {}),
  [expenses]);
  const topCategory = useMemo(() =>
    Object.keys(allTimeCatTotals).sort((a,b) => allTimeCatTotals[b]-allTimeCatTotals[a])[0],
  [allTimeCatTotals]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const last14 = useMemo(() => getLastNDays(14), [today]);

  // Simple mode shows only today's spending, so it needs its own slice.
  const todaysExpenses = useMemo(
    () => expenses.filter(e => e.date === today).slice().reverse(),
    [expenses, today]
  );
  const todaysTotal = useMemo(
    () => todaysExpenses.reduce((sum, e) => sum + e.amount, 0),
    [todaysExpenses]
  );

  const potBase = monthlyIncome > 0 ? monthlyIncome : netWorthTotal > 0 ? netWorthTotal : 1;
  const usableFillPct = Math.min(100, (usableTotal/potBase)*100);
  const nwFillActual = netWorthTotal > 0 ? Math.min(100, (usableTotal/netWorthTotal)*100+20) : 0;

  // ── Reminders ─────────────────────────────────────────────────────────────
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const istNow = useMemo(() => nowIST(), [today]);
  const reminders = useMemo(() => {
    const recurringReminders = recurring
      .filter(r => {
        const days = daysFromToday(r.nextDue);
        if (days > 3) return false;   // remind up to 3 days before (matches EMI window)
        if (dismissedMap[r.id] === today) return false;
        if (r.paused) return false;
        // nextDue only advances when a bill is paid, so anything inside the
        // window is genuinely unpaid. The old "paid this calendar month" check
        // silenced weekly bills for the rest of the month after one payment.
        return true;
      })
      .map(r => ({ id:r.id, name:r.name, amount:r.amount, daysUntil:daysFromToday(r.nextDue), dueDateStr:formatDate(r.nextDue), category:r.category }));
    const emiReminders = getEmiReminders(emis, today, dismissedMap);
    const cardReminders = getCardReminders(cards, today, dismissedMap);
    return [...recurringReminders, ...emiReminders, ...cardReminders].sort((a, b) => a.daysUntil - b.daysUntil);
  },
  [recurring, emis, cards, dismissedMap, today, istNow]);

  function dismissReminder(id) { setDismissedMap(p => ({ ...p, [id]: today })); }

  // ── Alerts: things to act on, and heads-ups ───────────────────────────────
  const ALERT_DEFAULTS = { bills:true, cards:true, limits:true, pace:true, salary:true, backup:true, logging:true };
  const [alertPrefs, setAlertPrefs] = useState(() => ({ ...ALERT_DEFAULTS, ...asObject(storageGet(KEYS.ALERT_PREFS, {})) }));
  useEffect(() => { storageSet(KEYS.ALERT_PREFS, alertPrefs); }, [alertPrefs]);
  const [notifView, setNotifView] = useState("list");

  // ── Notifications - fire once per day on due day ──────────────────────────
  const recurringRef = useRef(recurring);
  const dismissedMapRef = useRef(dismissedMap);
  const emisRef = useRef(emis);                                  // FIX: keep emis fresh in ref
  useEffect(() => { recurringRef.current = recurring; }, [recurring]);
  useEffect(() => { dismissedMapRef.current = dismissedMap; }, [dismissedMap]);
  useEffect(() => { emisRef.current = emis; }, [emis]);          // FIX: sync emis ref
  const cardsRef = useRef(cards);
  useEffect(() => { cardsRef.current = cards; }, [cards]);
  useEffect(() => {
    if (!notifEnabled) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const today2 = getTodayIST();
    // Guard so notifications only fire once per calendar day.
    // FIX: these per-day keys were written forever and never cleaned up, so
    // localStorage grew by one dead key every single day. Prune on the way in.
    const firedPrefix = "myspendr_notif_fired_";
    const firedKey = firedPrefix + today2;
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(firedPrefix) && k !== firedKey) localStorage.removeItem(k);
      }
    } catch { /* storage unavailable - not fatal */ }
    if (localStorage.getItem(firedKey)) return;

    const fired = [];
    // A bill's nextDue only moves forward when it's paid, so anything inside
    // the window below is genuinely unpaid.
    const dueRecurring = recurringRef.current.filter(r => !r.paused);

    [...dueRecurring, ...getEmiReminders(emisRef.current, today2, dismissedMapRef.current), ...getCardReminders(cardsRef.current, today2, dismissedMapRef.current)].forEach(r => {
      const days = r.nextDue !== undefined ? daysFromToday(r.nextDue) : r.daysUntil;
      if (days === undefined || days > 3 || days < 0) return;
      if (dismissedMapRef.current && dismissedMapRef.current[r.id] === today2) return;
      const dueLabel = days === 0 ? "is due today" : days === 1 ? "is due tomorrow" : `is due in ${days} days`;
      // Lock screens are public: no amounts and no account names, just the kind.
      const what = r.isCard ? "A card bill" : r.isEmi ? "An EMI" : "A bill";
      const body = `${what} ${dueLabel}. Open mySpendr to pay or mark it paid.`;
      try {
        new Notification("mySpendr", {
          body, icon: "/favicon.ico",
          tag: `myspendr-reminder-${r.id}-${today2}`,
        });
        fired.push({ id: uid(), name: r.name, body, date: today2, ts: Date.now() });
      } catch (e) { console.warn("[notif] failed:", e.message); }
    });

    // Only claim the day once something actually went out.
    if (fired.length > 0) {
      localStorage.setItem(firedKey, "1");
      // FIX: setNotifLog was never called anywhere, so the in-app notification
      // history was permanently empty.
      setNotifLog(prev => [...fired, ...prev].slice(0, 50));
    }
  }, [notifEnabled, today]);

  async function toggleNotif() {
    if (!notifEnabled) {
      const granted = await requestNotifPermission();
      if (granted) { setNotifEnabled(true); showToast("Notifications on!"); }
      else showToast("Permission denied - enable in browser settings");
    } else { setNotifEnabled(false); showToast("Notifications off"); }
  }

  // ── Expense CRUD ──────────────────────────────────────────────────────────
  function resetExpenseForm() {
    setAmount(""); setNote(""); setDate(today); setEditingId(null); setDupWarning(false); setPendingSplitLog(null);
    const def = banks.find(b=>b.isDefault) || banks[0];
    setPaySource(def ? `bank:${def.id}` : "bank:1");
  }

  // ── Bank CRUD ─────────────────────────────────────────────────────────────
  function saveBank() {
    if (!bankFormName.trim()) return;
    if (bankEditId) {
      // FIX: `Number(bankFormBalance) || bk.balance` meant a balance of 0 was
      // falsy and silently kept the old value - you could never zero an account.
      setBanks(b => b.map(bk => {
        if (bk.id !== bankEditId) return bk;
        const raw = String(bankFormBalance).trim();
        const parsed = Number(raw);
        const balance = raw !== "" && Number.isFinite(parsed) && parsed >= 0 ? parsed : bk.balance;
        const last4 = /^\d{4}$/.test(String(bankFormLast4).trim()) ? String(bankFormLast4).trim() : "";
        return { ...bk, name: bankFormName.trim(), balance, last4, finish: bankFormFinish || bk.finish || "" };
      }));
      showToast("Bank updated!");
    } else {
      const newId = uid();
      const isFirst = banks.length === 0;
      const raw = String(bankFormBalance).trim();
      const parsed = Number(raw);
      setBanks(b => [...b, {
        id: newId,
        name: bankFormName.trim(),
        balance: raw !== "" && Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
        isDefault: isFirst,
      }]);
      showToast("Bank added!");
    }
    setBankFormName(""); setBankFormBalance(""); setBankEditId(null);
  }
  // FIX: deleting a bank used to leave three kinds of orphan behind -
  //   1. its balance simply vanished from net worth,
  //   2. every past expense still pointed at `bank:<deletedId>`, so editing or
  //      deleting one refunded into nothing and the money was lost,
  //   3. `paySource` could still name the dead account, so the next expense
  //      was recorded but no balance ever moved.
  // The balance is now swept into the surviving default account and every
  // reference is repointed at it.
  function deleteBank(id) {
    if (banks.length <= 1) { showToast("At least one bank required"); return; }
    const removed = banks.find(bk => bk.id === id);
    if (!removed) return;
    const survivors = banks.filter(bk => bk.id !== id);
    const heirIdx = Math.max(0, survivors.findIndex(bk => bk.isDefault));
    const heir = survivors[heirIdx];

    setBanks(survivors.map((bk, i) => i === heirIdx
      ? { ...bk, isDefault: true, balance: (Number(bk.balance)||0) + (Number(removed.balance)||0) }
      : bk));
    setExpenses(prev => prev.map(e =>
      e.paySource === `bank:${id}` ? { ...e, paySource: `bank:${heir.id}` } : e));
    setPaySource(prev => (prev === `bank:${id}` ? `bank:${heir.id}` : prev));

    const moved = Number(removed.balance) || 0;
    showToast(moved > 0
      ? `Removed — ₹${moved.toLocaleString("en-IN")} moved to ${heir.name}`
      : "Bank removed.");
  }
  function setDefaultBank(id) {
    setBanks(b => b.map(bk => ({ ...bk, isDefault: bk.id===id })));
    showToast("Default bank updated!");
  }
  function adjustBankBalanceDirect(id, dir, val) {
    const num = Number(val)||0;
    if (num <= 0) return;
    setBanks(b => b.map(bk => bk.id===id ? { ...bk, balance: dir==="add" ? (Number(bk.balance)||0)+num : Math.max(0,(Number(bk.balance)||0)-num) } : bk));
    logActivity({ kind:"adjust", [dir==="add" ? "to" : "from"]: `bank:${id}`, amount:num, note: dir==="add" ? "Manual add" : "Manual deduct" });
    showToast(`${dir==="add"?"+":"-"}₹${num.toLocaleString("en-IN")} · ${banks.find(b=>b.id===id)?.name||"bank"}`);
  }
  // Total bank balance = sum of all bank accounts (declared above near usableTotal)

  function saveExpense(force) {
    if (!isValidAmount(amount)) {
      setAmountShake(true); setTimeout(() => setAmountShake(false), 500); return;
    }
    const num = Number(amount);
    if (!editingId && !force) {
      // In Travel mode the typed amount is foreign currency, so compare like with like.
      const dup = travelMode.active
        ? expenses.find(e => e.date===date && e.category===selCat && e.fxCurrency===travelMode.currency && Number(e.fxAmount)===num)
        : expenses.find(e => e.date===date && e.category===selCat && !e.fxCurrency && Number(e.amount)===num);
      if (dup) { setDupWarning(true); return; }
    }
    setDupWarning(false);
    if (editingId) {
      // FIX: `old` was dereferenced without a null check, unlike deleteExpense.
      const old = expenses.find(e => e.id===editingId);
      if (!old) { showToast("That expense no longer exists."); resetExpenseForm(); return; }
      // Foreign-currency expenses keep the rate they were created at, even if
      // the trip's current rate has since been edited in Settings.
      const isFx = !!old.fxCurrency;
      const rate = isFx ? old.fxRate : null;
      const inrNum = isFx ? Math.round(num * rate) : num;
      // Refund old source, then deduct the new one (exactly once each)
      refundSource(old.paySource || "bank", old.amount);
      chargeSource(paySource, inrNum);
      setExpenses(p => p.map(e => e.id===editingId ? { ...e, amount:inrNum, category:selCat, note, date, paySource, trip: old.trip||null, fxCurrency: isFx?old.fxCurrency:null, fxAmount: isFx?num:null, fxRate: isFx?rate:null } : e));
      showToast("Updated!");
      // FIX: editing used to call logDay(date), which meant changing an old
      // expense's date silently credited a brand-new streak day.
    } else {
      const isFx = travelMode.active;
      const inrNum = isFx ? Math.round(num * travelMode.rate) : num;
      const card = isCardSource(paySource) ? cards.find(c => `card:${c.id}` === paySource) : null;
      const srcName = paySource === "cash" ? "cash" : card ? card.name : (resolveBank(paySource, banks)?.name || "bank");
      // For a card, the "balance" is the credit still available on it.
      const currentBal = paySource === "cash"
        ? (Number(pot.usableCash)||0)
        : card ? Math.max(0, (Number(card.limit)||0) - (Number(card.outstanding)||0))
        : (Number(resolveBank(paySource, banks)?.balance)||0);
      chargeSource(paySource, inrNum);
      setExpenses(p => [...p, { id:uid(), amount:inrNum, category:selCat, note, date, paySource, trip: isFx ? (travelMode.tripName.trim()||"Trip") : null, fxCurrency: isFx?travelMode.currency:null, fxAmount: isFx?num:null, fxRate: isFx?travelMode.rate:null }]);
      // FIX: the low-balance warning used to be its own showToast() call
      // immediately overwritten by the success toast, so it was never visible.
      const budgetNote = catBudgetNote(selCat, inrNum, date);
      if (pendingSplitLog) setSplits(prev => prev.map(s => s.id===pendingSplitLog ? { ...s, shareLogged:true } : s));
      showToast(budgetNote + (isFx
        ? `Added · ${getCurrency(travelMode.currency).symbol}${num.toLocaleString("en-IN")} ≈ ₹${inrNum.toLocaleString("en-IN")}`
        : inrNum > currentBal
          ? (card
              ? `Added · over ${srcName}'s limit (₹${currentBal.toLocaleString("en-IN")} was available)`
              : `Added · only ₹${currentBal.toLocaleString("en-IN")} was in ${srcName}`)
          : card ? `Added · charged to ${srcName}` : `Added · deducted from ${srcName}`));
    }
    setTab("home");
    resetExpenseForm();
  }

  function editExpense(item) { setEditingId(item.id); setAmount(String(item.fxCurrency ? item.fxAmount : item.amount)); setSelCat(item.category); setNote(item.note); setDate(item.date); setPaySource(item.paySource||"bank"); }

  const undoTimer = useRef(null);
  function deleteExpense(id) {
    const exp = expenses.find(e => e.id===id);
    if (!exp) return;
    refundSource(exp.paySource || "bank", exp.amount);
    setExpenses(p => p.filter(e => e.id!==id));
    clearTimeout(undoTimer.current);
    setPendingDelete(prev => ({ items: [...(prev?.items || []), exp] }));
    undoTimer.current = setTimeout(() => setPendingDelete(null), 5000);
  }
  function undoDeleteExpense() {
    if (!pendingDelete || !pendingDelete.items.length) return;
    clearTimeout(undoTimer.current);
    const items = pendingDelete.items;
    items.forEach(exp => chargeSource(exp.paySource || "bank", exp.amount));
    setExpenses(p => [...p, ...items]);
    setPendingDelete(null);
    showToast(items.length === 1 ? "Restored." : `Restored ${items.length} expenses.`);
  }

  // ── Recurring CRUD ────────────────────────────────────────────────────────
  function resetRForm() { setRName(""); setRAmount(""); setRCat(categories[0]?.name||""); setRFreq("Monthly"); setRDueDate(today); setREditId(null); setShowRForm(false); }
  function saveRecurring() {
    if (!rName.trim() || !isValidAmount(rAmount)) return;
    const nextDue = getNextDueDate(rDueDate, rFreq);
    const entry = { id:rEditId||uid(), name:rName.trim(), amount:Number(rAmount), category:rCat, frequency:rFreq, dueDate:rDueDate, nextDue, paid:[] };
    if (rEditId) { setRecurring(p => p.map(r => r.id===rEditId ? { ...entry, paid:r.paid, lastPaidFor:r.lastPaidFor } : r)); showToast("Updated!"); }
    else { setRecurring(p => [...p, entry]); showToast("Recurring added!"); }
    resetRForm();
  }
  function editRecurring(r) { setREditId(r.id); setRName(r.name); setRAmount(r.amount); setRCat(r.category); setRFreq(r.frequency); setRDueDate(r.dueDate||r.startDate||today); setShowRForm(true); }
  function deleteRecurring(id) { setRecurring(p => p.filter(r => r.id!==id)); showToast("Removed."); }
  function markPaid(r, source="bank") {
    const pd = today;
    const dueNow = r.nextDue || r.dueDate || pd;
    // Double-pay guard: a cycle can be paid once it's within 3 days of its due
    // date (or overdue), or any time if the previous cycle is still unpaid.
    if (daysFromToday(dueNow) > 3 && recurPaidThisCycle(r) &&
        !window.confirm(`${r.name} is already paid for this cycle. Pay the ${formatDate(dueNow)} payment early?`)) return;
    const def = banks.find(b=>b.isDefault) || banks[0];
    const src = source === "cash" ? "cash" : (def ? `bank:${def.id}` : "cash");
    // Advance exactly one period from the date being paid, keeping the bill's
    // day of month. If several cycles were missed it stays overdue until each
    // is paid, instead of jumping to "today".
    const nextDue = stepDate(dueNow, r.frequency, recurAnchorDay(r));
    setExpenses(p => [...p, { id:uid(), amount:r.amount, category:r.category, note:`${r.name} (${r.frequency})`, date:pd, paySource:src }]);
    setRecurring(p => p.map(item => item.id!==r.id ? item : { ...item, nextDue, lastPaidFor: dueNow, paid:[...(item.paid||[]), pd].slice(-36) }));
    chargeSource(src, r.amount);
    setDismissedMap(prev => { const n={...prev}; delete n[r.id]; return n; });
    showToast(`${r.name} paid from ${src === "cash" ? "cash" : (def?.name || "bank")}!`);
  }
  function skipRecurring(r) {
    const dueNow = r.nextDue || r.dueDate || today;
    const next = stepDate(dueNow, r.frequency, recurAnchorDay(r));
    if (!window.confirm(`Skip the ${formatDate(dueNow)} payment of ${r.name}? Nothing is deducted.`)) return;
    setRecurring(p => p.map(x => x.id !== r.id ? x : { ...x, nextDue: next, skipped: [...(x.skipped || []), dueNow].slice(-24) }));
    setDismissedMap(prev => { const n = { ...prev }; delete n[r.id]; return n; });
    showToast(`Skipped · next due ${formatDate(next)}`);
  }
  // Paused bills drop out of reminders and the monthly commitment. Resuming
  // moves the due date to the next upcoming one instead of showing every
  // paused cycle as overdue.
  function togglePauseRecurring(r) {
    setRecurring(p => p.map(x => x.id !== r.id ? x : x.paused
      ? { ...x, paused: false, nextDue: getNextDueDate(x.nextDue || x.dueDate, x.frequency) }
      : { ...x, paused: true }));
    showToast(r.paused ? `${r.name} resumed` : `${r.name} paused — no reminders until you resume`);
  }
  // Record an EMI paid outside the app (or before the old bug misfiled it)
  // without deducting anything again.
  function markEmiPaidOnly(loanId) {
    const loan = emis.find(e => e.id === loanId);
    if (!loan) return;
    const monthKey = getEmiDueMonth(loan, today);
    const [yy, mm] = monthKey.split("-");
    const label = `${MONTH_LABELS[Number(mm) - 1]} ${yy}`;
    if (!window.confirm(`Mark the ${label} EMI for ${loan.name} as already paid? No money will be deducted.`)) return;
    setEmis(prev => prev.map(e => e.id !== loan.id ? e : { ...e, paidMonths: [...(e.paidMonths || []), monthKey] }));
    setDismissedMap(prev => { const n = { ...prev }; delete n[`emi-${loan.id}`]; return n; });
    showToast(`${label} EMI marked as paid`);
  }
  // Single EMI payment path for the Loans tab and the reminder banners. Pays
  // the oldest unpaid month first, so a missed month is settled before the
  // current one instead of silently disappearing.
  function payEmiLoan(loanId, source = "bank") {
    const loan = emis.find(e => e.id === loanId);
    if (!loan) return;
    if ((loan.paidMonths||[]).length >= Number(loan.tenure)) { showToast("This loan is already fully repaid."); return; }
    const monthKey = getEmiDueMonth(loan, today);
    if (monthKey > today.slice(0,7)) { showToast("This month's EMI is already paid!"); return; }
    const def = banks.find(b=>b.isDefault) || banks[0];
    const src = source === "cash" ? "cash" : (def ? `bank:${def.id}` : "cash");
    setEmis(prev => prev.map(e => e.id!==loan.id ? e : { ...e, paidMonths:[...(e.paidMonths||[]), monthKey] }));
    setExpenses(prev => [...prev, { id:uid(), amount:loan.emi, category:"Bills", note:`${loan.name} EMI`, date:today, paySource:src }]);
    chargeSource(src, loan.emi);
    setDismissedMap(prev => { const n = { ...prev }; delete n[`emi-${loan.id}`]; return n; });
    const [yy, mm] = monthKey.split("-");
    showToast(`₹${loan.emi.toLocaleString("en-IN")} EMI paid for ${MONTH_LABELS[Number(mm)-1]} ${yy}`);
  }
  function payFromReminder(item, source) {
    if (item.isCard) {
      // Card bills can be paid in part or in full, so instead of guessing an
      // amount, open the card's pay panel.
      if (travelMode.active) { showToast("Switch off Travel mode, then pay from Bills → Cards."); return; }
      setFocusCardId(item.cardId); setBillsSubTab("cards"); setTab("bills");
      return;
    }
    if (item.isEmi) { payEmiLoan(item.loanId, source); return; }
    const r = recurring.find(x => x.id===item.id); if (r) markPaid(r, source);
  }

  // ── Recurring suggestions ─────────────────────────────────────────────────
  function adoptSuggestion(s) {
    setREditId(null); setRName(s.name); setRAmount(String(s.amount));
    setRCat(categories.some(c => c.name === s.category) ? s.category : (categories[0]?.name || ""));
    setRFreq("Monthly"); setRDueDate(getNextDueDate(s.lastDate, "Monthly")); setShowRForm(true);
  }
  function dismissSuggestion(s) { setDismissedMap(p => ({ ...p, [`sugg:${s.key}`]: "never" })); }

  // ── Credit card bill payment ──────────────────────────────────────────────
  // Moves money out of a bank/cash and into the card, in part or in full.
  // Deliberately not an expense: the purchases were already counted when they
  // were charged to the card. Returns true on success so the panel can close.
  function payCardBill(cardId, rawAmount, source) {
    const card = cards.find(c => c.id === cardId);
    if (!card) return false;
    const out = Number(card.outstanding) || 0;
    if (out <= 0) { showToast("Nothing due on this card."); return false; }
    if (!isValidAmount(rawAmount)) { showToast("Enter an amount to pay."); return false; }
    const fromCash = source === "cash";
    const bank = fromCash ? null : resolveBank(source, banks);
    if (!fromCash && !bank) { showToast("Pick an account to pay from."); return false; }
    const available = fromCash ? (Number(pot.usableCash)||0) : (Number(bank.balance)||0);
    const srcName = fromCash ? "cash" : bank.name;
    const amt = Math.min(Number(rawAmount), out);   // never overpay the card
    if (amt > available) { showToast(`Only ₹${available.toLocaleString("en-IN")} available in ${srcName}.`); return false; }

    const cycle = getCardNextDueDate(card, today).slice(0, 7);
    const paidBefore = cardPaidInCycle(card, cycle);
    // Minimum is judged against the bill as it stood before this cycle's payments.
    const metMin = paidBefore + amt >= cardMinDue(out + paidBefore);
    const realSrc = fromCash ? "cash" : `bank:${bank.id}`;

    if (fromCash) setPot(p => deductPot(p, "cash", amt));
    else setBanks(b => deductBank(b, realSrc, amt));
    setCards(cs => cs.map(c => c.id !== cardId ? c : {
      ...c,
      outstanding: Math.max(0, (Number(c.outstanding)||0) - amt),
      payments: [...(c.payments||[]), { id:uid(), amount:amt, date:today, source:realSrc, cycle }].slice(-60),
      minMetMonths: metMin && !(c.minMetMonths||[]).includes(cycle) ? [...(c.minMetMonths||[]), cycle] : (c.minMetMonths||[]),
    }));
    setDismissedMap(prev => { const n = { ...prev }; delete n[`cc-${cardId}`]; return n; });
    logActivity({ kind:"card", from: realSrc, to: `card:${cardId}`, amount: amt, note: amt >= out ? "Paid in full" : "Part payment" });
    showToast(amt >= out
      ? `${card.name} paid in full!`
      : `₹${amt.toLocaleString("en-IN")} paid to ${card.name} · ₹${(out - amt).toLocaleString("en-IN")} left`);
    return true;
  }

  // ── Budget ────────────────────────────────────────────────────────────────
  function saveBudget() {
    const raw = String(budgetInput).trim();
    if (raw === "") return;
    const n = Number(raw);
    // FIX: no validation - a non-numeric entry set budget to NaN, which made
    // "remaining" render as NaN everywhere.
    if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) { showToast("Enter a budget between 0 and 1,00,00,000."); return; }
    setBudget(n); setBudgetInput(""); setEditingBudget(false); showToast("Budget updated!");
  }

  // ── Categories ────────────────────────────────────────────────────────────
  // NOTE: this input is intentionally uncontrolled (via ref, not React state).
  // Making it a controlled input caused a bug on mobile (most visible in portrait
  // mode) where every keystroke re-rendered the field and reset the cursor to the
  // start, so each new letter got inserted before the previous ones — the text
  // effectively came out reversed. Reading the value from the DOM on submit
  // avoids re-rendering on every keystroke entirely, so the browser handles the
  // cursor natively and typing behaves normally.
  // Adds a category (or finds an existing one, ignoring case) and returns its name.
  function createCategory(raw, extra = {}) {
    const name = String(raw || "").trim().replace(/\s+/g, " ");
    if (!name) { showToast("Type a category name first."); return null; }
    if (name.length > 30) { showToast("Keep it under 30 characters."); return null; }
    const existing = categories.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.name;
    setCategories(p => {
      const used = new Set(p.map(c => c.colorIdx % CAT_PALETTE.length));
      const free = CAT_PALETTE.findIndex((_, k) => !used.has(k));
      return sortCategories([...p, { name, colorIdx: free >= 0 ? free : p.length % CAT_PALETTE.length, excludeFromBudget:false, limit:0, icon:"", ...extra }]);
    });
    return name;
  }
  function pickNewCategory(raw) {
    const name = createCategory(raw);
    if (!name) return;
    setSelCat(name); setCatPickerOpen(false); setCatPickerQuery("");
    showToast(categories.some(c => c.name === name) ? `"${name}" selected` : `"${name}" added and selected`);
  }

  function setCatLimit(catName, raw) {
    const s = String(raw).trim();
    const n = s === "" ? 0 : Number(s);
    if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) { showToast("Enter a valid monthly limit."); return; }
    setCategories(p => p.map(c => c.name===catName ? { ...c, limit:n } : c));
    showToast(n ? `${catName} limit: ₹${n.toLocaleString("en-IN")}/month` : `${catName} limit removed`);
  }

  // Renames everywhere the name is used: past expenses, bills, open forms.
  function renameCategory(oldName, newName) {
    if (oldName === "Others") { showToast("The Others category can't be renamed."); return false; }
    const name = String(newName || "").trim().replace(/\s+/g, " ");
    if (!name || name === oldName) return true;
    if (name.length > 30) { showToast("Keep it under 30 characters."); return false; }
    if (categories.some(c => c.name !== oldName && c.name.toLowerCase() === name.toLowerCase())) { showToast("A category with that name already exists."); return false; }
    const count = expenses.filter(e => e.category === oldName).length;
    setCategories(p => sortCategories(p.map(c => c.name === oldName ? { ...c, name } : c)));
    setExpenses(p => p.map(e => e.category === oldName ? { ...e, category: name } : e));
    setRecurring(p => p.map(r => r.category === oldName ? { ...r, category: name } : r));
    if (selCat === oldName) setSelCat(name);
    if (rCat === oldName) setRCat(name);
    if (filterCat === oldName) setFilterCat(name);
    if (drillCat === oldName) setDrillCat(name);
    showToast(`Renamed to "${name}" · ${count} expense${count === 1 ? "" : "s"} updated`);
    return true;
  }
  // Save from the category sheet: name, limit, icon, colour, budget switch.
  function saveCatEdit() {
    const ec = editCat; if (!ec) return;
    const limitNum = String(ec.limit).trim() === "" ? 0 : Number(String(ec.limit).replace(/[,₹\s]/g, ""));
    if (!Number.isFinite(limitNum) || limitNum < 0 || limitNum > MAX_AMOUNT) { showToast("Enter a valid monthly limit."); return; }
    const fields = { limit: limitNum, colorIdx: ec.colorIdx, icon: ec.icon, excludeFromBudget: ec.excludeFromBudget };
    if (ec.isNew) {
      const name = String(ec.name || "").trim();
      if (categories.some(c => c.name.toLowerCase() === name.toLowerCase())) { showToast("A category with that name already exists."); return; }
      if (!createCategory(name, fields)) return;
      showToast(`"${name}" added`);
    } else {
      let name = ec.orig;
      if (ec.name.trim() !== ec.orig) { if (!renameCategory(ec.orig, ec.name)) return; name = ec.name.trim().replace(/\s+/g, " "); }
      setCategories(p => p.map(c => (c.name === ec.orig || c.name === name) ? { ...c, ...fields } : c));
      if (ec.name.trim() === ec.orig) showToast(`${name} saved`);
    }
    setEditCat(null); setCatDeleteConfirm(null);
  }

  function toggleCatBudgetExclusion(catName) {
    setCategories(p => p.map(c => c.name===catName ? { ...c, excludeFromBudget: !c.excludeFromBudget } : c));
  }

  // Remove a category. Its expenses are reassigned to "Others" (auto-created if
  // missing) and the original category name is recorded in each expense's note
  // by default, so nothing about where the spend used to be categorized is lost.
  function deleteCategory(catName) {
    if (catName === "Others") { showToast("The Others category can't be removed."); return; }
    if (categories.length <= 1) { showToast("You need at least one category."); return; }
    setCategories(prev => {
      const rest = prev.filter(c => c.name !== catName);
      const hasOthers = rest.some(c => c.name === "Others");
      return sortCategories(hasOthers ? rest : [...rest, { name:"Others", colorIdx: rest.length % CAT_PALETTE.length, excludeFromBudget:false }]);
    });
    setExpenses(prev => prev.map(e => {
      if (e.category !== catName) return e;
      const tag = `(was: ${catName})`;
      return { ...e, category:"Others", note: e.note ? `${e.note} ${tag}` : tag };
    }));
    if (selCat === catName) setSelCat("Others");
    // FIX: only selCat was repointed, so the recurring form kept a dangling
    // reference to the deleted category.
    if (rCat === catName) setRCat("Others");
    setRecurring(prev => prev.map(r => r.category === catName ? { ...r, category: "Others" } : r));
    setCatDeleteConfirm(null);
    showToast(`"${catName}" removed — its expenses moved to Others`);
  }

  // ── Friends & Splitting ──────────────────────────────────────────────────
  // Deliberately its own data (friends/splits), never written into `expenses` —
  // splitting a bill with friends should never affect the budget/expense totals
  // unless the person explicitly logs their own share as a real expense.
  function addFriend() {
    const name = (newFriendInputRef.current?.value || "").trim();
    if (!name) return;
    if (friends.find(f => f.name.toLowerCase()===name.toLowerCase())) { showToast("That friend is already added."); return; }
    setFriends(p => [...p, { id:uid(), name }]);
    if (newFriendInputRef.current) newFriendInputRef.current.value = "";
    showToast(`${name} added!`);
  }
  function deleteFriend(id) {
    setFriends(p => p.filter(f => f.id!==id));
    setItemParticipantIds(p => p.filter(x => x!==id));
    setItemPaidBy(p => p===id ? "me" : p);
    setFriendDeleteConfirm(null);
    showToast("Friend removed.");
  }
  function splitPersonName(id) {
    if (id === "me") return userName ? userName : "Me";
    return friends.find(f => f.id===id)?.name || "Removed friend";
  }
  function toggleItemParticipant(id) {
    setItemParticipantIds(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id]);
  }
  // One split "topic" (e.g. a whole day out, or a trip) is made of several
  // itemized expenses — each with its own payer and its own list of who that
  // particular expense is split between. Whether the payer shares in the cost
  // of their own expense is simply whether their own checkbox is ticked in
  // that item's participant list — no separate toggle needed. Settlement nets
  // every item's paid/owed against each other before working out who owes whom.
  function computeItemizedSettlement(items) {
    const balanceMap = {}; // id -> { id, name, paid, owed }
    function ensure(id) {
      if (!balanceMap[id]) balanceMap[id] = { id, name: splitPersonName(id), paid:0, owed:0 };
      return balanceMap[id];
    }
    let total = 0;
    items.forEach(it => {
      const amt = Number(it.amount) || 0;
      if (amt <= 0) return;
      total += amt;
      ensure(it.paidBy).paid += amt;
      const participants = [...new Set(it.participantIds || [])];
      const n = participants.length || 1;
      const share = amt / n;
      participants.forEach(pid => { ensure(pid).owed += share; });
    });
    const balances = Object.values(balanceMap).map(b => ({ ...b, balance: Math.round((b.paid - b.owed) * 100) / 100 }));
    const debtors = balances.filter(b => b.balance < -0.005).map(b => ({ ...b })).sort((a,b) => a.balance - b.balance);
    const creditors = balances.filter(b => b.balance > 0.005).map(b => ({ ...b })).sort((a,b) => b.balance - a.balance);
    const transactions = [];
    let i = 0, j = 0;
    while (i < debtors.length && j < creditors.length) {
      const d = debtors[i], c = creditors[j];
      const amt = Math.round(Math.min(-d.balance, c.balance) * 100) / 100;
      if (amt > 0.005) transactions.push({ from:d.name, to:c.name, amount:amt });
      d.balance = Math.round((d.balance + amt) * 100) / 100;
      c.balance = Math.round((c.balance - amt) * 100) / 100;
      if (Math.abs(d.balance) < 0.01) i++;
      if (Math.abs(c.balance) < 0.01) j++;
    }
    return { total, balances, transactions };
  }
  function resetItemDraft() {
    setItemAmount(""); setItemNote(""); setSplitEditingItemId(null);
    // keep itemPaidBy/itemParticipantIds as-is — a day out usually has the
    // same group and often the same payer for the next expense too.
  }
  function addOrUpdateSplitItem() {
    const amt = Number(itemAmount);
    if (!(amt > 0)) { showToast("Enter a valid amount."); return; }
    if (itemParticipantIds.length === 0) { showToast("Pick at least one person this expense is split between."); return; }
    const item = { id: splitEditingItemId || uid(), amount: amt, note: itemNote.trim(), paidBy: itemPaidBy, participantIds: [...itemParticipantIds] };
    setSplitItems(prev => splitEditingItemId ? prev.map(it => it.id===splitEditingItemId ? item : it) : [...prev, item]);
    resetItemDraft();
  }
  function editSplitItem(id) {
    const it = splitItems.find(x => x.id===id);
    if (!it) return;
    setItemAmount(String(it.amount)); setItemNote(it.note||""); setItemPaidBy(it.paidBy); setItemParticipantIds([...it.participantIds]); setSplitEditingItemId(id);
  }
  function removeSplitItem(id) {
    setSplitItems(prev => prev.filter(it => it.id!==id));
    if (splitEditingItemId===id) resetItemDraft();
  }
  function toggleTransactionPaid(splitId, txIndex) {
    setSplits(prev => prev.map(s => s.id!==splitId ? s : {
      ...s,
      transactions: s.transactions.map((t,i) => i===txIndex ? { ...t, paid: !t.paid } : t)
    }));
  }
  function previewSplit() {
    if (splitItems.length === 0) { showToast("Add at least one expense to this split topic."); return; }
    setSplitResult(computeItemizedSettlement(splitItems));
  }
  function saveSplit() {
    if (splitItems.length === 0) { showToast("Add at least one expense to this split topic."); return; }
    const result = computeItemizedSettlement(splitItems);
    const itemsWithNames = splitItems.map(it => ({ ...it, paidByName: splitPersonName(it.paidBy), participantNames: it.participantIds.map(splitPersonName) }));
    const record = { id:uid(), title: splitTitle.trim() || "Split", date: today, items: itemsWithNames, total: result.total, transactions: result.transactions.map(t => ({ ...t, paid:false })) };
    setSplits(prev => [record, ...prev]);
    setSplitResult(result);
    showToast("Split saved!");
  }
  function resetSplitForm() {
    setSplitTitle(""); setSplitItems([]); resetItemDraft(); setItemPaidBy("me"); setItemParticipantIds([]); setSplitResult(null);
  }
  // Your own cost from a split: your slice of every item you were part of,
  // whoever paid for it. That's what belongs in your budget.
  function mySplitShare(s) {
    const total = (s.items || []).reduce((sum, it) => {
      const ps = [...new Set(it.participantIds || [])];
      return ps.includes("me") ? sum + (Number(it.amount) || 0) / ps.length : sum;
    }, 0);
    return Math.round(total * 100) / 100;
  }
  function logSplitShare(s) {
    resetExpenseForm();
    setAmount(String(mySplitShare(s)));
    setNote(`Split: ${s.title}`);
    setDate(s.date && s.date <= today ? s.date : today);
    setPendingSplitLog(s.id);
    setTab("scanvoice");
    showToast("Pick a category and pay source, then add.");
  }
  function deleteSplit(id) {
    setSplits(prev => prev.filter(s => s.id!==id));
    setSplitDeleteConfirm(null);
    showToast("Split deleted.");
  }

  // ── Pot helpers ───────────────────────────────────────────────────────────
  // Cash-in-hand adjustments. Bank balances are adjusted through
  // adjustBankBalanceDirect, which targets a specific account.
  function quickAdjust(field, mode, val) {
    const num = Number(val)||0;
    if (!(num > 0) || !mode) return;
    setPot(p => ({ ...p, [field]: mode==="add" ? (Number(p[field])||0)+num : Math.max(0,(Number(p[field])||0)-num) }));
    logActivity({ kind:"adjust", [mode==="add" ? "to" : "from"]: "cash", amount:num, note: mode==="add" ? "Manual add" : "Manual deduct" });
    showToast(`${mode==="add"?"+":"-"}₹${num.toLocaleString("en-IN")} cash`);
  }
  // FIX: this used to subtract the delta from `pot.usableBank` - a field that
  // nothing reads, because `usableTotal` is derived from the `banks` array.
  // The net effect was that moving ₹50,000 into Savings *added* ₹50,000 to net
  // worth instead of transferring it. The delta now moves through the real
  // default bank account, and the transfer is capped at what's actually there.
  function updateNWField(field, val) {
    const newVal = Math.max(0, Number(val)||0);
    const label = field === "savings" ? "Savings" : "Investments";
    // Savings underpins the goal allocations - letting it drop below the
    // committed total would make goals claim money that no longer exists.
    if (field === "savings" && newVal < allocatedToGoals) {
      showToast(`₹${allocatedToGoals.toLocaleString("en-IN")} is committed to goals — release a goal first.`);
      return false;
    }
    const diff = newVal - (Number(pot[field])||0);
    if (diff === 0) return true;
    const def = banks.find(b=>b.isDefault) || banks[0];
    if (!def) { setPot(p => ({ ...p, [field]: newVal })); return true; }
    const available = Number(def.balance)||0;
    if (diff > 0 && diff > available) {
      showToast(`Only ₹${available.toLocaleString("en-IN")} available in ${def.name}`);
      return false;
    }
    setPot(p => ({ ...p, [field]: newVal }));
    setBanks(b => b.map(bk => bk.id===def.id
      ? { ...bk, balance: Math.max(0, (Number(bk.balance)||0) - diff) }
      : bk));
    logActivity({ kind:"move", from: diff > 0 ? `bank:${def.id}` : label, to: diff > 0 ? label : `bank:${def.id}`, amount: Math.abs(diff), note: label });
    showToast(diff > 0
      ? `₹${diff.toLocaleString("en-IN")} moved from ${def.name} to ${label}`
      : `₹${(-diff).toLocaleString("en-IN")} moved from ${label} back to ${def.name}`);
    return true;
  }
  // The field used to transfer money on every keystroke (typing 50000 moved
  // 5, 50, 500…), and backspacing below the goal-committed amount was blocked
  // mid-edit. Now it's a draft that only moves money on Save.
  function commitNW(field) {
    const v = nwDraft[field];
    if (v === undefined) return;
    if (updateNWField(field, v)) setNwDraft(d => { const n = { ...d }; delete n[field]; return n; });
  }

  // ── Salary auto-credit ────────────────────────────────────────────────────
  // Monthly incomes with an auto-credit day are credited to the default bank
  // once that day arrives. The ref stops a double credit if the effect runs
  // twice before state settles (e.g. React StrictMode in development).
  const autoCreditedRef = useRef(new Set());
  useEffect(() => {
    const monthKey = today.slice(0,7);
    const dayNum = Number(today.slice(8,10));
    const due = (pot.incomes||[]).filter(i =>
      i.active && i.frequency === "Monthly" && Number(i.autoDay) > 0 && dayNum >= Number(i.autoDay) &&
      !(i.creditedMonths||[]).includes(monthKey) && !autoCreditedRef.current.has(`${i.id}:${monthKey}`));
    if (due.length === 0) return;
    const def = banks.find(b=>b.isDefault) || banks[0];
    if (!def) return;
    due.forEach(i => autoCreditedRef.current.add(`${i.id}:${monthKey}`));
    const total = due.reduce((s,i) => s + (Number(i.amount)||0), 0);
    setBanks(b => b.map(bk => bk.id===def.id ? { ...bk, balance:(Number(bk.balance)||0)+total } : bk));
    setPot(p => ({ ...p, incomes:(p.incomes||[]).map(i => due.some(d => d.id===i.id) ? { ...i, creditedMonths:[...(i.creditedMonths||[]), monthKey] } : i) }));
    showToast(`₹${total.toLocaleString("en-IN")} auto-credited to ${def.name} (${due.map(i => i.label).join(", ")})`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, pot.incomes]);

  // ── Income / extras ───────────────────────────────────────────────────────
  function resetIncomeForm() { setIncName(""); setIncAmt(""); setIncFreq("Monthly"); setIncAutoDay(""); setIncEditId(null); setShowIncomeForm(false); }
  function saveIncome() {
    if (!incName.trim() || !isValidAmount(incAmt)) return;
    const num = Number(incAmt);
    const autoDay = incFreq === "Monthly" ? Math.max(0, Math.min(28, Math.round(Number(incAutoDay) || 0))) : 0;
    if (incEditId) {
      // Editing changes future credits only. It never touches the bank: money
      // already received stays received (the old code pushed the difference
      // into the bank on every edit).
      setPot(p => ({ ...p, incomes:(p.incomes||[]).map(i => i.id!==incEditId ? i : { ...i, label:incName.trim(), amount:num, frequency:incFreq, autoDay }) }));
      showToast("Updated!");
    } else {
      const monthKey = today.slice(0,7);
      const def = banks.find(b=>b.isDefault) || banks[0];
      // With an auto-credit day still ahead this month, let the scheduler credit it then.
      const waitForAuto = autoDay > 0 && Number(today.slice(8,10)) < autoDay;
      const creditNow = !!def && !waitForAuto;
      const id = uid();
      // Crediting on add now also marks the month, so the Credit button can't
      // add the same salary a second time.
      const entry = { id, label:incName.trim(), amount:num, frequency:incFreq, active:true, autoDay, creditedMonths: creditNow ? [monthKey] : [] };
      setPot(p => ({ ...p, incomes:[...(p.incomes||[]), entry] }));
      if (creditNow) {
        autoCreditedRef.current.add(`${id}:${monthKey}`);
        setBanks(b => b.map(bk => bk.id===def.id ? { ...bk, balance:(Number(bk.balance)||0)+num } : bk));
        showToast(`₹${num.toLocaleString("en-IN")} credited to ${def.name} for this month`);
      } else {
        showToast(waitForAuto ? `Income added · auto-credits on day ${autoDay}` : "Income added!");
      }
    }
    resetIncomeForm();
  }
  // Removing an income source only stops future credits; money already
  // received stays in the bank (it used to be pulled back out).
  function deleteIncome(id) {
    setPot(p => ({ ...p, incomes:(p.incomes||[]).filter(i => i.id!==id) }));
    showToast("Income removed · money already credited stays in your bank");
  }
  function editIncome(inc) { setIncEditId(inc.id); setIncName(inc.label); setIncAmt(inc.amount); setIncFreq(inc.frequency); setIncAutoDay(inc.autoDay ? String(inc.autoDay) : ""); setShowIncomeForm(true); }
  // FIX: this had no guard at all, so the button could be tapped repeatedly to
  // credit the same salary over and over. One credit per income per month.
  function creditIncome(inc) {
    const monthKey = today.slice(0,7);
    if ((inc.creditedMonths||[]).includes(monthKey)) { showToast("Already credited this month!"); return; }
    const def = banks.find(b=>b.isDefault) || banks[0];
    if (!def) { showToast("Add a bank account first."); return; }
    setBanks(b => b.map(bk => bk.id===def.id ? { ...bk, balance:(Number(bk.balance)||0)+(Number(inc.amount)||0) } : bk));
    setPot(p => ({ ...p, incomes:(p.incomes||[]).map(i => i.id!==inc.id ? i : { ...i, creditedMonths:[...(i.creditedMonths||[]), monthKey] }) }));
    showToast(`₹${Number(inc.amount).toLocaleString("en-IN")} credited to ${def.name}!`);
  }
  function saveExtra() {
    if (!extraLabel.trim() || !isValidAmount(extraAmt)) return;
    const entry = { id:uid(), label:extraLabel.trim(), amount:Number(extraAmt), date:extraDate };
    const def = banks.find(b=>b.isDefault) || banks[0];
    setPot(p => ({ ...p, extras:[...(p.extras||[]),entry] }));
    if (def) setBanks(b => b.map(bk => bk.id===def.id ? { ...bk, balance:(Number(bk.balance)||0)+Number(extraAmt) } : bk));
    setExtraLabel(""); setExtraAmt(""); setExtraDate(today); setShowExtraForm(false);
    showToast(`₹${Number(extraAmt).toLocaleString("en-IN")} added to ${def?.name||"bank"}!`);
  }
  function deleteExtra(id) {
    const ex = (pot.extras||[]).find(e => e.id===id);
    if (ex) {
      const def = banks.find(b=>b.isDefault) || banks[0];
      setPot(p => ({ ...p, extras:p.extras.filter(e => e.id!==id) }));
      if (def) setBanks(b => b.map(bk => bk.id===def.id ? { ...bk, balance:Math.max(0,(Number(bk.balance)||0)-ex.amount) } : bk));
    }
    showToast("Removed.");
  }

  // ── Goals ─────────────────────────────────────────────────────────────────
  function saveGoal() {
    if (!goalName.trim()) { showToast("Give the goal a name."); return; }
    if (!isValidAmount(goalTarget)) { showToast("Enter a target between 1 and 1,00,00,000."); return; }
    if (goalDeadline && goalDeadline < today) { showToast("Pick a deadline in the future."); return; }
    const entry = { id:goalEditId||uid(), name:goalName.trim(), target:Number(goalTarget), deadline:goalDeadline||null, createdOn:today };
    // FIX: editing a goal used to overwrite createdOn with today, resetting the
    // "saving since" date every time you touched it.
    if (goalEditId) {
      // Preserve everything the edit form doesn't own - money already set aside
      // must survive a rename or a change of target.
      setGoals(p => p.map(g => g.id===goalEditId
        ? { ...g, ...entry, createdOn: g.createdOn || today, saved: Number(g.saved)||0, contributions: g.contributions || [] }
        : g));
      showToast("Goal updated!");
    } else {
      setGoals(p => [...p, { ...entry, saved:0, contributions:[] }]);
      showToast("Goal added!");
    }
    setGoalName(""); setGoalTarget(""); setGoalDeadline(""); setGoalEditId(null); setShowGoalForm(false);
  }

  // Deleting a goal must hand its money back rather than silently destroying
  // it - the funds are real, they were moved out of a bank account.
  function deleteGoal(id) {
    const g = goals.find(x => x.id===id);
    const parked = Number(g?.saved) || 0;
    if (parked > 0) {
      const def = banks.find(b => b.isDefault) || banks[0];
      setPot(p => ({ ...p, savings: Math.max(0, (Number(p.savings)||0) - parked) }));
      if (def) setBanks(b => b.map(bk => bk.id===def.id ? { ...bk, balance:(Number(bk.balance)||0)+parked } : bk));
      showToast(`Goal removed — ₹${parked.toLocaleString("en-IN")} returned to ${def?.name || "your bank"}`);
    } else {
      showToast("Goal removed.");
    }
    setGoals(p => p.filter(x => x.id!==id));
    if (goalFundId===id) { setGoalFundId(null); setGoalFundAmt(""); }
  }

  function editGoal(g) { setGoalEditId(g.id); setGoalName(g.name); setGoalTarget(g.target); setGoalDeadline(g.deadline||""); setShowGoalForm(true); }

  // ── Setting money aside ───────────────────────────────────────────────────
  // A contribution is a real transfer: money leaves a bank account (or cash in
  // hand) and lands in savings, earmarked against one goal. Net worth is
  // unchanged, which is the point - it's the same money in a different pocket.
  function fundGoal(goalId, rawAmount, source) {
    const g = goals.find(x => x.id===goalId);
    if (!g) return;
    if (!isValidAmount(rawAmount)) { showToast("Enter an amount between 1 and 1,00,00,000."); return; }
    const wanted = Number(rawAmount);
    const room = Math.max(0, (Number(g.target)||0) - (Number(g.saved)||0));
    if (room === 0) { showToast("This goal is already fully funded."); return; }
    const fromCash = source === "cash";
    const available = fromCash
      ? (Number(pot.usableCash)||0)
      : (Number(resolveBank(source, banks)?.balance)||0);
    const srcName = fromCash ? "cash" : (resolveBank(source, banks)?.name || "your bank");
    if (available <= 0) { showToast(`No money available in ${srcName}.`); return; }

    // Never overshoot the target, and never spend more than is actually there.
    const amt = Math.min(wanted, room, available);

    setPot(p => ({
      ...p,
      usableCash: fromCash ? Math.max(0, (Number(p.usableCash)||0) - amt) : p.usableCash,
      savings: (Number(p.savings)||0) + amt,
    }));
    if (!fromCash) setBanks(b => deductBank(b, source, amt));
    logActivity({ kind:"goal", from: source, to: `Goal: ${g.name}`, amount: amt, note: "Set aside" });
    setGoals(prev => prev.map(x => x.id!==goalId ? x : {
      ...x,
      saved: (Number(x.saved)||0) + amt,
      contributions: [...(x.contributions||[]), { id:uid(), amount:amt, date:today, source }].slice(-50),
    }));

    const hit = (Number(g.saved)||0) + amt >= (Number(g.target)||0);
    const trimmed = amt < wanted;
    showToast(hit
      ? `${g.name} fully funded!`
      : `₹${amt.toLocaleString("en-IN")} set aside${trimmed ? ` (capped by ${srcName})` : ""}`);
    setGoalFundAmt("");
  }

  // Pull money back out of a goal and return it to a bank or to cash.
  function unfundGoal(goalId, rawAmount, dest) {
    const g = goals.find(x => x.id===goalId);
    if (!g) return;
    const parked = Number(g.saved)||0;
    if (parked <= 0) { showToast("Nothing set aside for this goal yet."); return; }
    if (!isValidAmount(rawAmount)) { showToast("Enter an amount between 1 and 1,00,00,000."); return; }
    const amt = Math.min(Number(rawAmount), parked);
    const toCash = dest === "cash";

    setGoals(prev => prev.map(x => x.id!==goalId ? x : {
      ...x,
      saved: Math.max(0, (Number(x.saved)||0) - amt),
      contributions: [...(x.contributions||[]), { id:uid(), amount:-amt, date:today, source:dest }].slice(-50),
    }));
    setPot(p => ({
      ...p,
      usableCash: toCash ? (Number(p.usableCash)||0) + amt : p.usableCash,
      savings: Math.max(0, (Number(p.savings)||0) - amt),
    }));
    if (!toCash) setBanks(b => refundBank(b, dest, amt));
    logActivity({ kind:"goal", from: `Goal: ${g.name}`, to: dest, amount: amt, note: "Taken out" });

    showToast(`₹${amt.toLocaleString("en-IN")} moved back to ${toCash ? "cash" : (resolveBank(dest, banks)?.name || "your bank")}`);
    setGoalFundAmt("");
  }

  function openGoalFunder(goalId, mode) {
    setGoalFundId(prev => (prev===goalId && goalFundMode===mode ? null : goalId));
    setGoalFundMode(mode);
    setGoalFundAmt("");
    const def = banks.find(b => b.isDefault) || banks[0];
    setGoalFundSource(def ? `bank:${def.id}` : "cash");
  }

  // ── PIN / biometrics ──────────────────────────────────────────────────────
  function resetPin() { storageRemove(KEYS.PIN); storageRemove(KEYS.BIO_CRED); storageRemove(KEYS.PIN_SKIP); setUnlocked(false); }
  function resetBiometric() { storageRemove(KEYS.BIO_CRED); showToast("Biometrics removed"); }

  // ── Backup & restore ─────────────────────────────────────────────────────
  // Everything lives in localStorage under the keys in KEYS, so a backup is
  // just every one of those raw JSON strings bundled into a single file the
  // person can keep or move to a new device. Import writes them straight
  // back to localStorage and reloads so every useState(() => storageGet(...))
  // initializer picks up the restored data fresh.
  function exportData() {
    try { downloadBackup(); setBackupMeta(m => ({ ...m, lastBackup: Date.now() })); showToast("Backup downloaded!"); }
    catch (e) { console.warn("[backup] export failed:", e.message); showToast("Couldn't create backup."); }
  }
  const importInputRef = useRef(null);
  function triggerImport() { importInputRef.current?.click(); }
  function handleImportFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = ""; // reset so picking the same file again still fires onChange
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { showToast("That file is too large to be a mySpendr backup."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try { parsed = JSON.parse(reader.result); } catch { showToast("Couldn't read that file."); return; }
      const data = parsed && typeof parsed === "object" && parsed.app === "mySpendr" ? parsed.data : null;
      if (!data || typeof data !== "object") { showToast("That doesn't look like a mySpendr backup."); return; }
      // Only known keys whose values are valid JSON. The sanitizers still
      // reshape everything on the next load.
      const usable = Object.values(KEYS).filter(k => {
        if (BACKUP_EXCLUDE.has(k) || !Object.prototype.hasOwnProperty.call(data, k) || typeof data[k] !== "string") return false;
        try { JSON.parse(data[k]); return true; } catch { return false; }
      });
      if (usable.length === 0) { showToast("No usable data in that backup."); return; }
      const when = parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleDateString() : "an unknown date";
      if (!window.confirm(`Restore the backup from ${when}? It replaces everything on this device.`)) return;
      // Pending debounced saves would otherwise overwrite the restored data.
      Object.keys(_saveTimers).forEach(k => clearTimeout(_saveTimers[k]));
      usable.forEach(k => { try { localStorage.setItem(k, data[k]); } catch { /* skip one bad key */ } });
      showToast("Restored! Reloading…");
      setTimeout(() => window.location.reload(), 700);
    };
    reader.onerror = () => showToast("Couldn't read that file.");
    reader.readAsText(file);
  }

  // ── Name ──────────────────────────────────────────────────────────────────
  function saveName() { const n = nameInput.trim(); if (!n) return; setUserName(n); setEditingName(false); setNameInput(""); showToast("Name saved!"); }

  // ── Theme ─────────────────────────────────────────────────────────────────
  const bg       = isRetro ? (dark?RETRO_THEME_DARK.bg:RETRO_THEME.bg)       : isLuxe ? LX.bg       : dark ? tn("#030712") : "#f8fafc";
  const cardBg   = isRetro ? (dark?RETRO_THEME_DARK.cardBg:RETRO_THEME.cardBg)   : isLuxe ? LX.cardBg   : dark ? tn("#111827") : "#ffffff";
  const border   = isRetro ? (dark?RETRO_THEME_DARK.border:RETRO_THEME.border)   : isLuxe ? LX.border   : dark ? tn("#1f2937") : "#f1f5f9";
  const textMain = isRetro ? (dark?RETRO_THEME_DARK.textMain:RETRO_THEME.textMain) : isLuxe ? LX.textMain : dark ? "#f9fafb" : tn("#111827");
  const textMute = isRetro ? (dark?RETRO_THEME_DARK.textMute:RETRO_THEME.textMute) : isLuxe ? LX.textMute : dark ? "#6b7280" : "#6b7280";
  const inputBg  = isRetro ? (dark?RETRO_THEME_DARK.inputBg:RETRO_THEME.inputBg)  : isLuxe ? LX.inputBg  : dark ? tn("#1f2937") : "#ffffff";
  const inputBorder = isRetro ? (dark?RETRO_THEME_DARK.inputBorder:RETRO_THEME.inputBorder) : isLuxe ? LX.inputBorder : dark ? tn("#374151") : "#e5e7eb";
  const subbg    = isRetro ? (dark?RETRO_THEME_DARK.subbg:RETRO_THEME.subbg)    : isLuxe ? LX.subbg    : dark ? tn("#1f2937") : "#f8fafc";
  const R = isRetro ? { card:0, input:0, btn:0 } : isLuxe ? { card:20, input:12, btn:14 } : { card:16, input:12, btn:12 }; // true sharp rectangles in Retro theme

  // Retro cards are a single visual language: thick ink outline + hard offset
  // shadow, no rounding. Every card in the app now shares these three tokens
  // instead of hand-rolling `1px solid ${border}` at each call site.
  const cardBorderW = isRetro ? "2.5px" : "1px";
  const cardBorder  = `${cardBorderW} solid ${border}`;
  const cardShadow  = isRetro ? rShadow(4) : "none";
  // Same treatment with a caller-supplied border colour (used by the accent-
  // tinted cards, which previously hardcoded their own 1px border).
  const tintBorder  = (c) => `${cardBorderW} solid ${c}`;
  const cardStyle  = { background:cardBg, border:cardBorder, borderRadius:R.card, padding:16, marginBottom:12, boxShadow:cardShadow };
  const inputStyle = { background:inputBg, border:isRetro?`2.5px solid ${inputBorder}`:`1px solid ${inputBorder}`, color:textMain, borderRadius:R.input, padding:"10px 12px", fontSize:15, outline:"none", width:"100%", boxSizing:"border-box" };
  const btnPrimary   = { background:accent, color:isRetro?(dark?onAccent(accent):RETRO_THEME.border):onAccent(accent), border:isRetro?`2.5px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:"none", borderRadius:R.btn, padding:"10px 16px", fontSize:14, fontWeight:800, cursor:"pointer" };
  const btnSecondary = { background:isRetro?cardBg:isLuxe?subbg:(dark?tn("#374151"):"#f3f4f6"), color:isRetro?(dark?RETRO_THEME_DARK.textMain:RETRO_THEME.textMain):isLuxe?textMain:(dark?"#d1d5db":tn("#374151")), border:isRetro?`2.5px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:isLuxe?`1px solid ${border}`:"none", borderRadius:R.btn, padding:"8px 12px", fontSize:13, fontWeight:isRetro?700:500, cursor:"pointer" };
  const btnGreen  = { background:isRetro?"#e1f7ea":isLuxe?(dark?"rgba(110,231,183,0.12)":"#E3F3EC"):(dark?"#064e3b":"#d1fae5"), color:isRetro?"#0f7a4a":isLuxe?(dark?"#6EE7B7":"#0B7A55"):(dark?"#34d399":"#065f46"), border:isRetro?"2.5px solid #0f7a4a":"none", borderRadius:R.btn, padding:"6px 12px", fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", gap:4 };
  // FIX (mobile icon fit): 4px padding around a 14px icon gave a ~22px tap
  // target, well under the ~32-36px minimum for reliable mobile tapping. Now a
  // fixed 32x32 flex-centered hit area so Edit/Trash icons sit dead-center.
  const btnDanger = { background:"none",border:"none",cursor:"pointer",color:textMute,padding:0,width:32,height:32,minWidth:32,minHeight:32,borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 };

  // Shown above the submit button in every Add Expense form instance (normal,
  // simple mode, travel mode) when saveExpense() detects a same-day/category/
  // amount duplicate. "Add anyway" calls saveExpense(true) to bypass the check.
  const dupWarningBanner = dupWarning && (
    <div style={{ display:"flex",alignItems:"center",gap:8,padding:"8px 10px",borderRadius:10,background:dark?"rgba(245,158,11,0.12)":"#fffbeb",border:`1px solid ${dark?"rgba(245,158,11,0.3)":"#fde68a"}`,marginBottom:10 }}>
      <span style={{ flexShrink:0,display:"flex" }}><Glyph d={ICON_PATHS.alert} size={17}/></span>
      <span style={{ flex:1,fontSize:12,color:dark?"#fbbf24":"#92400e" }}>Already logged {travelMode.active ? getCurrency(travelMode.currency).symbol : "₹"}{Number(amount).toLocaleString("en-IN")} for {selCat} on this date. Add anyway?</span>
      <button onClick={() => { haptic(8); saveExpense(true); }} style={{ ...btnSecondary,padding:"4px 8px",fontSize:11,flexShrink:0 }}>Add anyway</button>
      <button onClick={() => setDupWarning(false)} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,padding:0,width:32,height:32,minWidth:32,minHeight:32,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}><XIcon/></button>
    </div>
  );

  const alerts = useMemo(() => {
    const act = [], heads = [];
    const mk = today.slice(0, 7);
    const dom = Number(today.slice(8, 10));
    reminders.forEach(r => {
      if (r.isCard ? !alertPrefs.cards : !alertPrefs.bills) return;
      const when = r.daysUntil < 0 ? `${Math.abs(r.daysUntil)} day${r.daysUntil === -1 ? "" : "s"} overdue` : r.daysUntil === 0 ? "due today" : r.daysUntil === 1 ? "due tomorrow" : `due in ${r.daysUntil} days`;
      act.push({ key:r.id, type:r.isCard ? "card" : r.isEmi ? "emi" : "bill", item:r, urgent:r.daysUntil <= 0,
        title:`${r.name} ${when}`,
        sub: r.isCard ? `₹${r.amount.toLocaleString("en-IN")} outstanding · minimum ₹${(r.minDue || 0).toLocaleString("en-IN")} · ${r.dueDateStr}` : `₹${r.amount.toLocaleString("en-IN")} · ${r.dueDateStr}` });
    });
    if (alertPrefs.logging && streakNudge && dismissedMap[`log-${streakNudge}`] !== today) {
      act.push(streakNudge === "today"
        ? { key:"log-today", type:"logtoday", title:"Nothing logged today", sub: streakInfo.count > 0 ? `Add today's spends, or mark it a no-spend day to keep your ${streakInfo.count}-day streak.` : "Add today's spends, or mark it a no-spend day." }
        : { key:"log-yesterday", type:"logyday", title:"Yesterday: nothing logged", sub: streakInfo.status[yesterdayStr] === "shielded" ? "A shield covered it. Log it and you get the shield back." : "Add what you spent, or mark it as nothing spent." });
    }
    if (alertPrefs.salary && dom >= 3) {
      (pot.incomes || []).filter(i => i.active !== false && i.frequency === "Monthly" && Number(i.amount) > 0 && !(Number(i.autoDay) > 0)
        && !(i.creditedMonths || []).includes(mk) && dismissedMap[`inc-${i.id}`] !== today)
        .forEach(i => act.push({ key:`inc-${i.id}`, type:"salary", inc:i, title:`${i.label || "Income"} not marked for ${MONTH_LABELS[Number(mk.slice(5)) - 1]}`,
          sub:`₹${Number(i.amount).toLocaleString("en-IN")} · tap Mark received when it lands` }));
    }
    if (alertPrefs.limits) {
      catLimitRows.filter(r => r.pct >= 80 && dismissedMap[`lim-${r.name}`] !== today).forEach(r => heads.push({ key:`lim-${r.name}`, type:"limit", cat:r.name,
        title: r.pct >= 100 ? `${r.name} is over its limit` : `${r.name} is at ${r.pct}% of its limit`,
        sub:`₹${r.spent.toLocaleString("en-IN")} of ₹${r.limit.toLocaleString("en-IN")} this month` }));
    }
    if (alertPrefs.pace && budget > 0 && spent > 0 && daysElapsed >= 5 && dismissedMap["pace"] !== today) {
      const dim = new Date(Number(mk.slice(0, 4)), Number(mk.slice(5)), 0).getDate();
      const pace = Math.round(spent / daysElapsed * dim);
      if (pace > budget) heads.push({ key:"pace", type:"pace", title:"Spending faster than your budget",
        sub:`₹${spent.toLocaleString("en-IN")} so far · on pace for ₹${pace.toLocaleString("en-IN")}, budget ₹${budget.toLocaleString("en-IN")}` });
    }
    const lastB = Number(backupMeta.lastBackup) || 0;
    if (alertPrefs.backup && expenses.length >= 10 && (!lastB || Date.now() - lastB > 14 * 86400000) && dismissedMap["backup"] !== today) {
      heads.push({ key:"backup", type:"backup", title: lastB ? `Last backup was ${Math.floor((Date.now() - lastB) / 86400000)} days ago` : "You haven't backed up yet",
        sub:"Everything lives on this phone. Keep a copy in case it's lost." });
    }
    return { act, heads };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminders, alertPrefs, pot.incomes, dismissedMap, today, catLimitRows, budget, spent, daysElapsed, backupMeta, expenses.length, streakNudge, streakInfo, yesterdayStr]);

  const recentCats = useMemo(() => {
    const out = [];
    for (let k = expenses.length - 1; k >= 0 && out.length < 3; k--) { const c = expenses[k].category; if (!out.includes(c) && categories.some(x => x.name === c)) out.push(c); }
    return out;
  }, [expenses, categories]);
  const repeatables = useMemo(() => {
    const seen = new Set(), out = [];
    const sorted = expenses.map((e, k) => ({ e, k })).sort((a, b) => b.e.date.localeCompare(a.e.date) || b.k - a.k);
    for (const { e } of sorted) {
      if (out.length >= 6) break;
      if (e.trip || e.fxCurrency) continue;
      const key = `${(e.note || "").toLowerCase()}|${e.category}|${e.amount}`;
      if (seen.has(key)) continue;
      seen.add(key); out.push(e);
    }
    return out;
  }, [expenses]);
  const catSpendThisMonth = useMemo(() => {
    const m = {};
    expenses.forEach(e => { if (isInCurrentMonth(e.date)) m[e.category] = (m[e.category] || 0) + (Number(e.amount) || 0); });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, today]);

  // ── Summary card numbers (spending is never hidden) ──────────────────────
  const [sumMode, setSumMode] = useState("today");
  const summaryData = useMemo(() => {
    const counts = e => !excludedCats.includes(e.category);
    const now = new Date(today + "T00:00:00");
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const day = now.getDate();
    const sumWhere = f => expenses.filter(e => counts(e) && f(e)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const topOf = f => { const m = {}; expenses.filter(e => counts(e) && f(e)).forEach(e => { m[e.category] = (m[e.category] || 0) + e.amount; }); const t = Object.entries(m).sort((a, b) => b[1] - a[1])[0]; return t ? t[0] : null; };
    // this week, Monday first
    const dow = (now.getDay() + 6) % 7;
    const monday = new Date(now); monday.setDate(day - dow);
    const weekDays = Array.from({ length:7 }, (_, k) => { const d = new Date(monday); d.setDate(monday.getDate() + k); return ymd(d); });
    const bars = weekDays.map((d, k) => ({ label:"MTWTFSS"[k], v:sumWhere(e => e.date === d), today:d === today, future:d > today }));
    const weekSpent = bars.reduce((s, b) => s + b.v, 0);
    // usual day: average over the 30 days before today
    const from30 = new Date(now); from30.setDate(day - 30);
    const usual = sumWhere(e => e.date >= ymd(from30) && e.date < today) / 30;
    const todaySpent = sumWhere(e => e.date === today);
    const monthBeforeToday = sumWhere(e => isInCurrentMonth(e.date) && e.date < today);
    const monthSpent = monthBeforeToday + todaySpent;
    const daysLeftInclToday = dim - day + 1;
    const dayShare = budget > 0 ? Math.max(0, (budget - monthBeforeToday) / daysLeftInclToday) : 0;
    const weekShare = budget > 0 ? budget / dim * 7 : 0;
    const top = f => { const t = topOf(f); return t ? { top:t, topColor:getCatAccent(t) } : {}; };
    return {
      budget, day, dim, usable:usableTotal, dayShare, bars,
      pctBudget: budget > 0 ? Math.round(monthSpent / budget * 100) : 0,
      pctMonth: Math.round(day / dim * 100),
      today: { spent:todaySpent, ref: usual > 0 ? `usual ₹${Math.round(usual).toLocaleString("en-IN")}` : null,
        left: budget > 0 ? dayShare - todaySpent : null, leftLabel:"for today", overLabel:"today's share", ...top(e => e.date === today) },
      week:  { spent:weekSpent, ref:"this week", left: budget > 0 ? weekShare - weekSpent : null, leftLabel:"this week", overLabel:"this week", ...top(e => weekDays.includes(e.date)) },
      month: { spent:monthSpent, ref: budget > 0 ? `of ₹${budget.toLocaleString("en-IN")}` : "this month", left: budget > 0 ? budget - monthSpent : null, leftLabel:"this month", overLabel:"budget", ...top(e => isInCurrentMonth(e.date)) },
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, today, excludedCats, budget, usableTotal, categories]);

  const needsOnboarding = !onboardDone && expenses.length === 0 && totalBankBalance === 0 && !(pot.incomes || []).some(i => Number(i.amount) > 0);
  const backupDue = expenses.length >= 10 && Date.now() > (Number(backupMeta.snoozeUntil) || 0) &&
    (!backupMeta.lastBackup || Date.now() - Number(backupMeta.lastBackup) > 30 * 86400000);

  // ── 2.0 home data ─────────────────────────────────────────────────────────
  // Spend split by category for the segmented bar (top 4 + "Other").
  const luxeSpend = useMemo(() => {
    const by = {};
    expenses.forEach(e => { if (isInCurrentMonth(e.date) && !excludedCats.includes(e.category)) by[e.category] = (by[e.category] || 0) + e.amount; });
    const sorted = Object.entries(by).sort((a, b) => b[1] - a[1]);
    const segs = sorted.slice(0, 4).map(([name, v]) => ({ name, v }));
    const rest = sorted.slice(4).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) segs.push({ name: "Other", v: rest, other: true });
    return segs;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, excludedCats, today]);
  const prevMonthKey = (() => { const d = new Date(today + "T00:00:00"); return ym(new Date(d.getFullYear(), d.getMonth() - 1, 1)); })();
  const holderName = (userName || "").trim().split(" ")[0] || "";
  const stackItems = [
    { key:"sum", kind:"summary", mode:sumMode, onMode:setSumMode, data:summaryData, tierName:TIERS[tier].name, tierCard:TIERS[tier].card, tierInk:TIERS[tier].ink, aria:"Spending summary",
      streak:{ count:streakInfo.count, open:() => setShowStreakSheet(true) },
      nudge: streakNudge && { kind:streakNudge, count:streakInfo.count, onNoSpend:() => markNoSpend(streakNudge === "today" ? today : yesterdayStr), onAdd:() => addSpendsFor(streakNudge === "today" ? today : yesterdayStr) } },
    ...banks.map(b => ({ key:`b-${b.id}`, kind:"bank", face:finishOf(b, "bank"), last4:b.last4, holder:holderName, id:b.id, title:b.name, amount:Number(b.balance) || 0, isDefault:!!b.isDefault, aria:`${b.name}, bank account. Open accounts.` })),
    ...cards.map(c => ({ key:`c-${c.id}`, kind:"credit", face:finishOf(c, "credit"), last4:c.last4, id:c.id, title:c.name, amount:Number(c.outstanding) || 0, limit:Number(c.limit) || 0, due:getCardNextDueDate(c, today), aria:`${c.name}, credit card. Open card.` })),
    { key:"cash", kind:"cash", amount:Number(pot.usableCash) || 0, lastAtm: activity.find(a => a.kind === "transfer" && a.to === "cash") || null, aria:"Cash in hand. Open accounts." },
    { key:"sav", kind:"savings", amount:(Number(pot.savings) || 0) + (Number(pot.investments) || 0), goals: goals.slice(0, 2), aria:"Savings and investments. Open goals." },
    { key:"nw", kind:"networth", tier, amount:netWorthTotal, usable:usableTotal, name:userName || "",
      change: nwHistory[prevMonthKey] != null ? Math.round(netWorthTotal - nwHistory[prevMonthKey]) : null, aria:"Net worth. Hold to reveal, tap for details." },
    { key:"add", kind:"add", aria:"Add a bank account or credit card" },
  ];
  function openStackItem(it) {
    haptic(6);
    if (it.kind === "credit") { if (it.amount > 0) setFocusCardId(it.id); setBillsSubTab("cards"); setTab("bills"); return; }
    if (it.kind === "networth") { setPotSection("networth"); setTab("pot"); return; }
    if (it.kind === "savings") { setPotSection("goals"); setTab("pot"); return; }
    if (it.kind === "add") { setPotSection("usable"); setTab("pot"); showToast("Add a bank under Manage Banks, or a credit card in Bills → Cards"); return; }
    setPotSection("usable"); setTab("pot");
  }

  // One Add/Edit Expense form shared by the normal, Simple and Travel views.
  // It used to be copy-pasted three times and the copies had drifted apart
  // (future dates allowed in one, no currency hint in another…).
  const editingExp = editingId ? expenses.find(e => e.id === editingId) : null;
  function renderExpenseForm(variant) {
    const fxCur = variant === "travel" && !editingExp ? travelMode.currency : (editingExp?.fxCurrency || null);
    const fxRate = editingExp?.fxCurrency ? (Number(editingExp.fxRate) || 0) : travelMode.rate;
    const symbol = fxCur ? getCurrency(fxCur).symbol : "₹";
    const title = editingId ? "Edit expense" : variant === "travel" ? "Add trip expense" : "Add an expense";
    const splitDraft = variant === "full" && pendingSplitLog ? splits.find(s => s.id === pendingSplitLog) : null;
    const onEnter = e => { if (e.key === "Enter") saveExpense(); };
    const label = { display:"block",fontSize:11,fontWeight:600,color:textMute,marginBottom:4 };
    return (
      <div style={cardStyle}>
        <h2 style={{ margin:"0 0 12px",fontSize:14,fontWeight:600,color:textMain }}>{title}</h2>
        {splitDraft && (
          <div style={{ display:"flex",alignItems:"center",gap:8,padding:"8px 10px",borderRadius:isRetro?0:10,background:subbg,border:cardBorder,marginBottom:10,fontSize:12,color:textMain }}>
            <span style={{ flex:1 }}>Logging your share of <strong>{splitDraft.title}</strong></span>
            <button onClick={resetExpenseForm} title="Cancel" aria-label="Cancel" style={{ ...btnDanger,width:28,height:28,minWidth:28,minHeight:28 }}><XIcon/></button>
          </div>
        )}
        <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
          <div>
            <label style={label}>Amount ({symbol})</label>
            <input type="number" inputMode="decimal" value={amount}
              onChange={e => { const v=e.target.value; if(v===""||Number(v)>=0&&Number(v)<=MAX_AMOUNT) setAmount(v); }}
              onKeyDown={onEnter} placeholder="0" min="0" max={MAX_AMOUNT} autoFocus={variant==="simple"}
              style={{ ...inputStyle,animation:amountShake?"shake 0.4s ease":"none",outline:amountShake?"2px solid #ef4444":"none",fontSize:18,fontWeight:700,fontFamily:"'DM Mono',monospace" }}/>
            {fxCur && fxCur !== "INR" && isValidAmount(amount) && (
              <p style={{ margin:"4px 0 0",fontSize:11,color:textMute }}>≈ ₹{Math.round(Number(amount)*fxRate).toLocaleString("en-IN")}{editingExp?.fxCurrency ? " at the saved rate" : ""}</p>
            )}
          </div>
          <div>
            <label style={label} id="cat-pick-label">Category</label>
            <button type="button" aria-haspopup="listbox" aria-expanded={catPickerOpen} aria-labelledby="cat-pick-label"
              onClick={() => { haptic(5); setCatPickerOpen(o => !o); setCatPickerQuery(""); }}
              style={{ ...inputStyle,display:"flex",alignItems:"center",gap:8,cursor:"pointer",textAlign:"left",border:catPickerOpen?`1.5px solid ${navAccent}`:inputStyle.border }}>
              <CatTile name={selCat}/>
              <span style={{ flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:textMain }}>{selCat || "Choose"}</span>
              <span style={{ display:"flex",transform:catPickerOpen?"rotate(180deg)":"none",color:textMute }}><Glyph d={ICON_PATHS.down} size={16}/></span>
            </button>
          </div>
          {catPickerOpen && (() => {
            const q = catPickerQuery.trim().toLowerCase();
            const list = categories.filter(c => !q || c.name.toLowerCase().includes(q));
            const exact = categories.some(c => c.name.toLowerCase() === q);
            return (
              <div role="listbox" aria-label="Categories" style={{ gridColumn:"1 / -1",background:cardBg,border:`1px solid ${border}`,borderRadius:isRetro?0:16,padding:8,boxShadow:isRetro?rShadow(3):"0 14px 32px rgba(0,0,0,0.35)" }}>
                <label style={{ display:"flex",alignItems:"center",gap:8,padding:"0 10px",height:42,borderRadius:isRetro?0:12,background:subbg,border:`1px solid ${border}`,marginBottom:6 }}>
                  <Glyph d={ICON_PATHS.search} color={textMute} size={15}/>
                  <input value={catPickerQuery} onChange={e => setCatPickerQuery(e.target.value)} placeholder="Search or type a new one" aria-label="Search categories" autoFocus
                    onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (list[0] && (exact || list.length === 1)) { setSelCat(list[0].name); setCatPickerOpen(false); } else if (q) pickNewCategory(catPickerQuery); } if (e.key === "Escape") setCatPickerOpen(false); }}
                    style={{ flex:1,minWidth:0,background:"none",border:"none",outline:"none",color:textMain,fontSize:16,fontFamily:"inherit" }}/>
                </label>
                {!q && recentCats.length > 0 && (
                  <div style={{ display:"flex",gap:6,flexWrap:"wrap",padding:"2px 4px 8px" }}>
                    {recentCats.map(n => (
                      <button key={n} type="button" onClick={() => { haptic(5); setSelCat(n); setCatPickerOpen(false); }}
                        style={{ display:"flex",alignItems:"center",gap:6,padding:"5px 10px 5px 5px",borderRadius:99,background:subbg,border:`1px solid ${border}`,color:textMain,fontSize:12,cursor:"pointer",fontFamily:"inherit" }}>
                        <CatTile name={n} size={22}/>{n}
                      </button>
                    ))}
                  </div>
                )}
                <div style={{ maxHeight:250,overflowY:"auto" }}>
                  {list.map(c => (
                    <button key={c.name} type="button" role="option" aria-selected={c.name === selCat} onClick={() => { haptic(5); setSelCat(c.name); setCatPickerOpen(false); }}
                      style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"8px",borderRadius:isRetro?0:12,background:c.name === selCat ? subbg : "none",border:"none",color:textMain,fontSize:14,cursor:"pointer",textAlign:"left",fontFamily:"inherit" }}>
                      <CatTile name={c.name} size={30}/><span style={{ flex:1 }}>{c.name}</span>
                      {c.name === selCat && <Glyph d={ICON_PATHS.check} color={navAccent} size={16} width={2.2}/>}
                    </button>
                  ))}
                </div>
                {q && !exact && (
                  <button type="button" onClick={() => pickNewCategory(catPickerQuery)}
                    style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"10px",marginTop:4,borderRadius:isRetro?0:12,background:"none",border:`1px dashed ${border}`,color:textMain,fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"inherit" }}>
                    <Glyph d={ICON_PATHS.plus} color={navAccent} size={16} width={2.2}/>Add "{catPickerQuery.trim()}"
                  </button>
                )}
              </div>
            );
          })()}
        </div>
        {variant !== "simple" && (
          <div style={{ marginBottom:8 }}>
            {/* In Travel mode this date also drives the live FX rate lookup. */}
            <label style={label}>Date</label>
            <input type="date" value={date} max={today} onChange={e => setDate(e.target.value)} style={inputStyle}/>
          </div>
        )}
        <div style={{ marginBottom:8 }}>
          <label style={label}>Note (optional)</label>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="What was this for?" onKeyDown={onEnter} style={inputStyle}/>
        </div>
        <div style={{ marginBottom:12 }}>
          <label style={{ ...label,marginBottom:6 }}>Pay from</label>
          <SourcePill value={paySource} onChange={setPaySource} dark={dark} subbg={subbg} border={border} textMute={textMute} banks={banks} cards={cards} isRetro={isRetro}/>
        </div>
        {dupWarningBanner}
        <div style={{ display:"flex",gap:8,flexWrap:"wrap" }}>
          <button onClick={() => { haptic([10,20,10]); saveExpense(); }} style={{ ...btnPrimary,flex:1,padding:"12px 16px",fontSize:15 }}>
            {editingId ? "Update" : "Add expense"}
          </button>
          {editingId && <button onClick={resetExpenseForm} style={btnSecondary}>Cancel</button>}
        </div>
      </div>
    );
  }

  // ── Inject CSS custom property for accent ─────────────────────────────────
  useEffect(() => {
    document.documentElement.style.setProperty("--accent", accent);
    document.documentElement.style.setProperty("--on-accent", onAccent(accent));
  }, [accent]);

  // ── LOCK SCREEN ───────────────────────────────────────────────────────────
  if (!unlocked) return <PinLock onUnlock={() => setUnlocked(true)} dark={dark} accent={accent} isRetro={isRetro} userName={userName}/>;

  // ── CATEGORY DRILL-DOWN ───────────────────────────────────────────────────
  if (drillCat) {
    // Drill-down respects the active period filter
    const catExpenses = [...periodExpenses].filter(e => e.category===drillCat).sort((a,b) => new Date(b.date)-new Date(a.date));
    const catTotal = catExpenses.reduce((s,e) => s+e.amount, 0);
    const periodLabel = viewDay !== "all" ? formatDate(viewDay) : (() => { const [yr,mo] = viewMonth.split("-"); return MONTH_LABELS[Number(mo)-1]+" "+yr; })();
    const catAccent = getCatAccent(drillCat);
    return (
      <ErrorBoundary dark={dark}>
        <div className={isRetro?"retro-sharp":isLuxe?"luxe":undefined} style={{ minHeight:"100vh", background:bg, color:textMain, fontFamily:isLuxe?"'Sora','DM Sans',sans-serif":"'DM Sans',sans-serif" }}>
          <style>{`@keyframes tabFade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}.tabContent{animation:tabFade 0.15s ease}.mny-mask{filter:blur(7px);user-select:none;}${isRetro ? `.retro-sharp, .retro-sharp *, .retro-sharp *::before, .retro-sharp *::after { border-radius:0 !important; } .retro-sharp { font-family:'Space Grotesk','DM Sans',sans-serif !important; } .retro-sharp [style*="monospace"] { font-family:'Space Mono',monospace !important; }` : ``}`}</style>
          <div style={{ maxWidth:640, margin:"0 auto", padding:"24px 16px" }} className="tabContent">
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:20 }}>
              <button onClick={() => setDrillCat(null)} style={{ ...btnSecondary, display:"flex", alignItems:"center", padding:"6px 10px" }}><ChevronL/></button>
              <span style={{ ...getCatStyle(drillCat), padding:"4px 12px", borderRadius:99, fontSize:13, fontWeight:700 }}>{drillCat}</span>
              <span style={{ fontSize:20, fontWeight:800, fontFamily:"'DM Mono',monospace", color:catAccent, marginLeft:"auto" }}>₹{catTotal.toLocaleString("en-IN")}</span>
            </div>
            {/* Period label */}
            <div style={{ marginBottom:12,padding:"6px 12px",background:dark?"rgba(79,70,229,0.08)":"rgba(79,70,229,0.05)",borderRadius:10,display:"flex",alignItems:"center",justifyContent:"space-between" }}>
              <span style={{ fontSize:11,color:dark?"#818cf8":"#4f46e5",fontWeight:600 }}>{periodLabel}</span>
              <span style={{ fontSize:11,color:textMute }}>{catExpenses.length} expense{catExpenses.length!==1?"s":""} · ₹{catTotal.toLocaleString("en-IN")}</span>
            </div>
            {catExpenses.length===0
              ? <div style={{ ...cardStyle, textAlign:"center", padding:40 }}><p style={{ color:textMute, margin:0 }}>No expenses in {drillCat} for this period.</p></div>
              : catExpenses.map(item => (
                  <div key={item.id} style={{ ...cardStyle, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <div>
                      <p style={{ margin:0, fontSize:14, fontWeight:700, color:catAccent }}>₹{item.amount.toLocaleString("en-IN")}</p>
                      {item.note && <p style={{ margin:"2px 0 0", fontSize:12, color:textMute }}>{item.note}</p>}
                      <div style={{ display:"flex", gap:8, marginTop:4, alignItems:"center" }}>
                        <span style={{ fontSize:11, color:textMute }}>{formatDate(item.date)}</span>
                        {(() => { const b = paySourceBadge(item.paySource, dark); return (
                          <span style={{ display:"flex",alignItems:"center",gap:2,fontSize:10,fontWeight:600,padding:"1px 6px",borderRadius:6,background:b.bg,color:b.color }}>
                            {b.icon}{b.label}
                          </span>
                        ); })()}
                      </div>
                    </div>
                    <div style={{ display:"flex", gap:8 }}>
                      <button onClick={() => { setDrillCat(null); editExpense(item); setTab("scanvoice"); }} style={btnDanger} aria-label="Edit"><EditIcon/></button>
                      <button onClick={() => deleteExpense(item.id)} style={btnDanger} aria-label="Delete"><TrashIcon/></button>
                    </div>
                  </div>
                ))
            }
          </div>
        </div>
      </ErrorBoundary>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MAIN RENDER
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <ErrorBoundary dark={dark}>
      <div className={isRetro?"retro-sharp":isLuxe?"luxe":undefined} style={{ minHeight:"100vh", background:bg, color:textMain, fontFamily:isLuxe?"'Sora','DM Sans',sans-serif":"'DM Sans',sans-serif", transition:"background 0.3s" }}>
        <style>{`
          @keyframes tabFade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
          @keyframes shake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-6px)}40%,80%{transform:translateX(6px)}}
          @keyframes pulse{0%,100%{opacity:0.4}50%{opacity:1}}
          .tabContent{animation:tabFade 0.15s ease}
          button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible{outline:2px solid var(--accent) !important;outline-offset:2px}
          @media (pointer: coarse){input[style*="font-size: 12px"],input[style*="font-size: 13px"],input[style*="font-size: 14px"],input[style*="font-size: 15px"],select[style*="font-size: 12px"],select[style*="font-size: 13px"],select[style*="font-size: 14px"],select[style*="font-size: 15px"]{font-size:16px !important}}
          @media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none !important;transition:none !important}}
          input[type=number]::-webkit-inner-spin-button,input[type=number]::-webkit-outer-spin-button{opacity:1}
          input[type=number]{-moz-appearance:textfield}
          .mny-mask{filter:blur(7px);user-select:none;transition:filter 0.15s ease;}
          .acct-scroll{scrollbar-width:none}.acct-scroll::-webkit-scrollbar{display:none}
          .luxe [style*="DM Mono"]{font-family:'Sora','DM Sans',sans-serif !important;font-variant-numeric:tabular-nums;letter-spacing:-0.02em}
          ${isRetro ? `.retro-sharp { font-family:'Space Grotesk','DM Sans',sans-serif !important; }` : ``}
          ${isRetro ? `.retro-sharp [style*="monospace"]{ font-family:'Space Mono',monospace !important; }` : ``}
          ${isRetro ? `.retro-display{ font-family:'Racing Sans One',cursive !important; }` : ``}
          ${isRetro ? `.retro-sharp, .retro-sharp *, .retro-sharp *::before, .retro-sharp *::after { border-radius:0 !important; }` : ``}
        `}</style>

        <Toast msg={toast}/>
        {pendingDelete && (
          <div style={{ position:"fixed",bottom:"calc(env(safe-area-inset-bottom,0px) + 84px)",left:"50%",transform:"translateX(-50%)",zIndex:998,background:dark?tn("#1f2937"):tn("#111827"),color:"#fff",padding:"10px 10px 10px 16px",borderRadius:12,fontSize:13,fontWeight:500,boxShadow:"0 4px 20px rgba(0,0,0,0.25)",display:"flex",alignItems:"center",gap:10,whiteSpace:"nowrap" }}>
            <span>{pendingDelete.items.length === 1
              ? `Deleted ₹${pendingDelete.items[0].amount.toLocaleString("en-IN")} · ${pendingDelete.items[0].category}`
              : `Deleted ${pendingDelete.items.length} expenses`}</span>
            <button onClick={() => { haptic(8); undoDeleteExpense(); }}
              style={{ background:"none",border:"none",color:"#818cf8",fontWeight:700,fontSize:13,cursor:"pointer",padding:"4px 6px" }}>
              Undo
            </button>
          </div>
        )}

        <div style={{ maxWidth:640, margin:"0 auto", padding:"24px 16px" }} key={tab} className="tabContent">

          {/* ── HEADER ── */}
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16, flexWrap:"wrap", gap:8 }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, minWidth:0, flex:"1 1 160px" }}>
              <button onClick={() => { haptic(8); setShowSettings(true); }} aria-label="Profile and settings" title="Profile and settings"
                style={isRetro
                  ? { width:42,height:42,background:avatarColor(userName,isRetro),border:`2px solid ${retroLine}`,cursor:"pointer",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",padding:0 }
                  : { width:44,height:44,borderRadius:"50%",padding:2,background:TIERS[tier].card,border:"none",cursor:"pointer",flexShrink:0 }}>
                {isRetro
                  ? <span style={{ fontSize:15,fontWeight:800,color:retroLine }}>{getInitials(userName)}</span>
                  : <span style={{ display:"flex",width:"100%",height:"100%",borderRadius:"50%",background:bg,alignItems:"center",justifyContent:"center",fontSize:15,fontWeight:600,color:textMain,letterSpacing:"-0.02em" }}>{getInitials(userName)}</span>}
              </button>
              <div style={{ minWidth:0, flex:"1 1 auto", display:"flex", flexDirection:homeV2&&tab==="home"?"column-reverse":"column" }}>
                <h1 className={isRetro?"retro-display":undefined} style={{ margin:0,fontSize:isRetro?"clamp(16px, 5vw, 21px)":"clamp(15px, 4vw, 18px)",fontWeight:700,letterSpacing:"-0.3px",color:textMain,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis" }}>{tab==="home"?(homeV2?(userName?userName.trim().split(" ")[0]:<>mySpendr<span style={{ color:accent }}>.</span></>):getGreeting(userName)):isLuxe?<>mySpendr<span style={{ color:accent }}>.</span></>:"mySpendr"}</h1>
                <p style={{ margin:0,fontSize:11,color:travelMode.active?"#f97316":textMute,marginTop:1,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis" }}>{travelMode.active?`Travel mode · ${activeTripLabel}`:tab==="home"?(homeV2?(userName?getDayPart():`${getDayPart()} · tap the avatar to add your name`):(userName?"":"Tap avatar to set your name")):"Track. Save. Streak."}</p>
              </div>
            </div>
            <div style={{ display:"flex", gap:6, alignItems:"center", flexShrink:0 }}>
              <button onClick={() => { haptic(8); if (peeking) { setPeeking(false); setHideAmounts(false); } else setHideAmounts(h => !h); }}
                aria-pressed={amountsHidden} aria-label={amountsHidden ? "Balances hidden. Show balances" : "Balances shown. Hide balances"} title={amountsHidden ? "Show balances" : "Hide balances"}
                style={{ ...btnSecondary,height:44,padding:"0 12px 0 10px",display:"flex",alignItems:"center",gap:7,fontSize:12,fontWeight:600 }}>
                {amountsHidden ? <EyeOffIcon/> : <EyeIcon/>}{amountsHidden ? "Hidden" : "Shown"}
              </button>
              <button onClick={() => { haptic(8); setNotifView("list"); setShowNotifPanel(true); }} title="Notifications" aria-label={alerts.act.length ? `Notifications, ${alerts.act.length} need action` : "Notifications"}
                style={{ ...btnSecondary,padding:"8px 10px",display:"flex",alignItems:"center",justifyContent:"center",position:"relative",width:44,height:44 }}>
                <BellIcon size={18}/>
                {alerts.act.length>0 && <span aria-hidden="true" style={{ position:"absolute",top:2,right:2,minWidth:16,height:16,padding:"0 4px",boxSizing:"border-box",borderRadius:8,background:navAccent,color:onAccent(navAccent),fontSize:10,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",border:`2px solid ${cardBg}` }}>{alerts.act.length}</span>}
              </button>
            </div>
          </div>

          {/* ════════════════════════════════════════════════════════════════
              TRAVEL MODE - like Simple Mode, one page, but scoped to only the
              active trip: trip total, an add-expense form (auto-tagged), and
              only this trip's expenses. Everything else (other tabs, nav,
              other categories) is hidden while it's on.
          ════════════════════════════════════════════════════════════════ */}
          {travelMode.active && (
            <>
              {/* Trip total + name + currency */}
              <div style={{ ...cardStyle, border:tintBorder("#f97316"), background:dark?"rgba(249,115,22,0.06)":"#fff7ed" }}>
                <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10 }}>
                  <span style={{ fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:"#f97316" }}>Trip total</span>
                  <button onClick={() => { haptic(8); setTravelMode(tm => ({ ...tm, active:false })); }}
                    style={{ ...btnSecondary,padding:"5px 10px",fontSize:12 }}>Turn off</button>
                </div>
                <p className={mny} style={{ margin:0,fontSize:34,fontWeight:800,fontFamily:"'DM Mono',monospace",letterSpacing:"-1px",color:textMain }}>
                  {getCurrency(travelMode.currency).symbol}{activeTripFxTotal.toLocaleString("en-IN")}
                </p>
                <p style={{ margin:"2px 0 0",fontSize:12,color:textMute }}>≈ ₹{activeTripTotal.toLocaleString("en-IN")} total (all currencies)</p>
                <input value={travelMode.tripName} onChange={e => setTravelMode(tm => ({ ...tm, tripName:e.target.value }))} placeholder="Trip name (e.g. Goa)"
                  style={{ ...inputStyle,marginTop:10,fontSize:13,fontWeight:600,color:"#f97316",borderColor:dark?"rgba(249,115,22,0.3)":"#fed7aa" }}/>
                <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:8 }}>
                  <div>
                    <label style={{ display:"block",fontSize:10,fontWeight:600,color:textMute,marginBottom:4 }}>Currency</label>
                    <select value={travelMode.currency} onChange={e => setTravelMode(tm => ({ ...tm, currency:e.target.value }))}
                      style={{ ...inputStyle,fontSize:13,borderColor:dark?"rgba(249,115,22,0.3)":"#fed7aa" }}>
                      {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    {travelMode.currency === "INR" ? (
                      <>
                        <label style={{ display:"block",fontSize:10,fontWeight:600,color:textMute,marginBottom:4 }}>Rate</label>
                        <div style={{ ...inputStyle,fontSize:13,fontFamily:"'DM Mono',monospace",borderColor:dark?"rgba(249,115,22,0.3)":"#fed7aa",display:"flex",alignItems:"center",color:textMute }}>1.00 (local)</div>
                        <p style={{ margin:"3px 0 0",fontSize:10,color:textMute }}>Local currency — amounts are logged as-is, no conversion.</p>
                      </>
                    ) : (
                      <>
                        <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4 }}>
                          <label style={{ fontSize:10,fontWeight:600,color:textMute }}>1 {travelMode.currency} = ₹</label>
                          {FRANKFURTER_SUPPORTED.has(travelMode.currency) && (
                            <button onClick={() => { haptic(6); setTravelMode(tm => ({ ...tm, fxAuto: !tm.fxAuto })); }}
                              style={{ fontSize:10,fontWeight:800,letterSpacing:"0.04em",padding:"2px 7px",borderRadius:99,cursor:"pointer",
                                border:`1px solid ${travelMode.fxAuto?"#f97316":border}`,
                                background:travelMode.fxAuto?"#f97316":"transparent",
                                color:travelMode.fxAuto?"#fff":textMute }}>
                              {travelMode.fxAuto ? "LIVE" : "MANUAL"}
                            </button>
                          )}
                        </div>
                        <div style={{ position:"relative" }}>
                          <input type="number" inputMode="decimal" value={travelMode.rate}
                            readOnly={travelMode.fxAuto && fxStatus.state==="loading"}
                            onChange={e => { const v=e.target.value; if(v===""||Number(v)>=0) setTravelMode(tm => ({ ...tm, rate:v===""?0:Number(v), fxAuto:false })); }}
                            placeholder="83" min="0"
                            style={{ ...inputStyle,fontSize:13,fontFamily:"'DM Mono',monospace",borderColor:dark?"rgba(249,115,22,0.3)":"#fed7aa",
                              paddingRight:travelMode.fxAuto?28:undefined,
                              opacity:travelMode.fxAuto && fxStatus.state==="loading"?0.6:1 }}/>
                          {travelMode.fxAuto && fxStatus.state==="ok" && fxStatus.currency===travelMode.currency && fxStatus.date===date && (
                            <button title="Refresh live rate" aria-label="Refresh live rate" onClick={() => { haptic(6); delete fxCacheRef.current[`${travelMode.currency}_${date}`]; setFxRefreshNonce(n => n+1); }}
                              style={{ position:"absolute",right:6,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",fontSize:13,color:"#f97316",padding:2,lineHeight:1 }}>⟳</button>
                          )}
                        </div>
                        {travelMode.fxAuto && fxStatus.state==="loading" && (
                          <p style={{ margin:"3px 0 0",fontSize:10,color:textMute }}>Fetching {travelMode.currency}→INR rate for {formatDate(date)}…</p>
                        )}
                        {travelMode.fxAuto && fxStatus.state==="ok" && fxStatus.date===date && (
                          <p style={{ margin:"3px 0 0",fontSize:10,color:"#16a34a" }}>Live rate for {formatDate(date)}</p>
                        )}
                        {travelMode.fxAuto && fxStatus.state==="error" && (
                          <p style={{ margin:"3px 0 0",fontSize:10,color:"#ef4444" }}>{fxStatus.error}</p>
                        )}
                        {!FRANKFURTER_SUPPORTED.has(travelMode.currency) && (
                          <p style={{ margin:"3px 0 0",fontSize:10,color:textMute }}>No live source for {travelMode.currency} — enter rate manually.</p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Amount is entered in the trip currency; saveExpense() converts to INR and tags the trip. */}
              {renderExpenseForm("travel")}

              {/* This trip's expenses only */}
              {activeTripExpenses.length===0 ? (
                <div style={cardStyle}>
                  <p style={{ margin:0,fontSize:13,color:textMute,textAlign:"center",padding:"18px 0" }}>
                    No expenses logged for {activeTripLabel} yet.
                  </p>
                </div>
              ) : (
                <ExpenseDateList grouped={tripGrouped} dailyTotal={tripDailyTotal} today={today} dark={dark} cardBg={cardBg} border={border} subbg={subbg} textMute={textMute} getCatStyle={getCatStyle}
                  editExpense={editExpense} deleteExpense={deleteExpense} setDrillCat={setDrillCat} isRetro={isRetro} onRefund={refundExpense}/>
              )}

              {/* ── Other trips — kept last since Trip total, the add-expense
                  form, and this trip's own list are what you actually come to
                  Travel Mode for. This is a secondary "switch trip" action, so
                  it sits at the bottom rather than pushing the main content
                  down. Excludes the trip that's currently active. ── */}
              {tripNames.filter(name => name !== activeTripLabel).length > 0 && (
                <div style={{ ...cardStyle, marginTop:12 }}>
                  <h2 style={{ margin:"0 0 10px",fontSize:14,fontWeight:600,color:textMain }}>Other trips</h2>
                  {tripNames.filter(name => name !== activeTripLabel).map((name,i) => (
                    <button key={name} onClick={() => { haptic(8); setTravelMode(tm => ({ ...tm, tripName:name })); }}
                      style={{ width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 0",borderTop:i===0?"none":`1px solid ${border}`,background:"none",border:"none",cursor:"pointer",textAlign:"left" }}>
                      <span style={{ fontSize:13,color:textMain,fontWeight:600 }}>{name}</span>
                      <span style={{ fontSize:13,fontWeight:700,fontFamily:"'DM Mono',monospace",color:"#f97316" }}>₹{tripTotals[name].toLocaleString("en-IN")}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {!travelMode.active && tab==="home" && (
            <>
              {/* First-run setup */}
              {needsOnboarding && (
                <div style={{ ...cardStyle, border:tintBorder(accent) }}>
                  <p style={{ margin:"0 0 2px",fontSize:15,fontWeight:800,color:textMain }}>Welcome to mySpendr</p>
                  <p style={{ margin:"0 0 12px",fontSize:12,color:textMute }}>Set up in 30 seconds. Everything stays on this device, and you can change any of it later.</p>
                  <input value={ob.name} onChange={e => setOb(o => ({ ...o, name:e.target.value }))} placeholder="Your name" aria-label="Your name" style={{ ...inputStyle,marginBottom:8 }}/>
                  <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
                    <input value={ob.bank} onChange={e => setOb(o => ({ ...o, bank:e.target.value }))} placeholder={`Bank name (${banks[0]?.name || "Primary Bank"})`} aria-label="Bank name" style={inputStyle}/>
                    <input type="number" inputMode="decimal" value={ob.bal} onChange={e => setOb(o => ({ ...o, bal:e.target.value }))} placeholder="Bank balance ₹" aria-label="Bank balance" style={inputStyle}/>
                    <input type="number" inputMode="decimal" value={ob.cash} onChange={e => setOb(o => ({ ...o, cash:e.target.value }))} placeholder="Cash in hand ₹" aria-label="Cash in hand" style={inputStyle}/>
                    <input type="number" inputMode="decimal" value={ob.budget} onChange={e => setOb(o => ({ ...o, budget:e.target.value }))} placeholder="Monthly budget ₹" aria-label="Monthly budget" style={inputStyle}/>
                    <input type="number" inputMode="decimal" value={ob.salary} onChange={e => setOb(o => ({ ...o, salary:e.target.value }))} placeholder="Monthly salary ₹" aria-label="Monthly salary" style={inputStyle}/>
                    <input type="number" inputMode="numeric" value={ob.day} onChange={e => setOb(o => ({ ...o, day:e.target.value }))} placeholder="Payday (1–28)" aria-label="Payday" min="1" max="28" style={inputStyle}/>
                  </div>
                  <p style={{ margin:"0 0 10px",fontSize:11,color:textMute }}>If you've already been paid this month, your bank balance should include it — it won't be added twice.</p>
                  <div style={{ display:"flex",gap:8 }}>
                    <button onClick={finishOnboarding} style={{ ...btnPrimary,flex:1 }}>Save and start</button>
                    <button onClick={() => setOnboardDone(true)} style={btnSecondary}>Skip</button>
                  </div>
                </div>
              )}

              {/* Backup reminder */}

              {/* Tier change: congratulations on the way up, a quiet heads-up on the way down */}
              {tierState.event && tierState.event.type === "up" && (() => {
                const to = TIERS[tierState.event.to]; const nextT = TIER_ORDER[TIER_ORDER.indexOf(tierState.event.to) + 1];
                return (
                  <div role="status" style={{ ...cardStyle, background:to.card, color:to.ink, border:"none", boxShadow:"0 10px 24px rgba(0,0,0,0.25)" }}>
                    <div style={{ display:"flex",alignItems:"flex-start",gap:12 }}>
                      <TierMedal tier={tierState.event.to}/>
                      <div style={{ flex:1,minWidth:0 }}>
                        <p style={{ margin:0,fontSize:11,fontWeight:700,letterSpacing:"0.2em",textTransform:"uppercase",color:to.sub }}>Congratulations</p>
                        <p style={{ margin:"3px 0 0",fontSize:18,fontWeight:700,letterSpacing:"-0.01em" }}>You've reached {to.name}</p>
                        <p className={mny} style={{ margin:"4px 0 0",fontSize:12,lineHeight:1.5,color:to.sub }}>
                          Your net worth crossed {lakhs(tierLine(tierState.event.to))}, up from {TIERS[tierState.event.from].name}.{nextT ? ` Next stop: ${TIERS[nextT].name} at ${lakhs(tierLine(nextT))}.` : " That's the top tier — well done."}
                        </p>
                      </div>
                      <button onClick={() => { haptic(6); dismissTierEvent(); }} aria-label="Dismiss" title="Dismiss"
                        style={{ background:"rgba(0,0,0,0.08)",border:"none",borderRadius:10,width:32,height:32,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:to.ink,flexShrink:0 }}><XIcon/></button>
                    </div>
                  </div>
                );
              })()}
              {tierState.event && tierState.event.type === "down" && (() => {
                const from = TIERS[tierState.event.from], to = TIERS[tierState.event.to];
                return (
                  <div role="status" style={{ ...cardStyle, display:"flex",alignItems:"flex-start",gap:12 }}>
                    <span aria-hidden="true" style={{ width:36,height:36,borderRadius:12,background:dark?"rgba(245,158,11,0.12)":"#FEF3C7",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={dark?"#FBBF24":"#B45309"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
                    </span>
                    <div style={{ flex:1,minWidth:0 }}>
                      <p style={{ margin:0,fontSize:13,fontWeight:600,color:textMain }}>You've moved from {from.name} to {to.name}</p>
                      <p className={mny} style={{ margin:"3px 0 0",fontSize:12,lineHeight:1.5,color:textMute }}>
                        Your net worth is now ₹{Math.round(netWorthTotal).toLocaleString("en-IN")}, under {lakhs(tierLine(tierState.event.from))}. Get back above it and {from.name} returns.
                      </p>
                      <div style={{ display:"flex",gap:8,marginTop:8 }}>
                        <button onClick={() => { haptic(6); setPotSection("networth"); setTab("pot"); }} style={{ ...btnSecondary,padding:"6px 10px",fontSize:12 }}>See breakdown</button>
                        <button onClick={() => { haptic(6); dismissTierEvent(); }} style={{ ...btnSecondary,padding:"6px 10px",fontSize:12,background:"none" }}>Got it</button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* 1.0 Classic: the same swipeable accounts, without the 2.0 tiles */}
              {!homeV2 && (
                <AccountStack items={stackItems} mny={mny} onOpen={openStackItem} textMain={textMain} textMute={textMute} border={border} accent={accent} masked={amountsHidden} onPeek={peek} panel={{ cardBg, subbg, dark }}/>
              )}

              {/* 2.0: swipeable accounts + quick totals */}
              {homeV2 && (
                <>
                  <AccountStack items={stackItems} mny={mny} onOpen={openStackItem} textMain={textMain} textMute={textMute} border={border} accent={navAccent} masked={amountsHidden} onPeek={peek} panel={{ cardBg, subbg, dark }}
                    retroInk={isRetro ? (dark ? RETRO_THEME_DARK.border : RETRO_THEME.border) : undefined} retroShadow={isRetro ? RETRO_RUNTIME.ink : undefined}/>
                  <div style={{ display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:10,marginBottom:12 }}>
                    {[["Due soon", reminders.length ? `${reminders.length} bill${reminders.length === 1 ? "" : "s"}` : "None", reminders.some(r => r.daysUntil <= 0) ? (dark ? "#FCA5A5" : "#B91C1C") : textMain, "bills"], ["Saved", compactINR((Number(pot.savings)||0)+(Number(pot.investments)||0)), isRetro?(dark?"#38D6CF":"#137A63"):dark?"#6EE7B7":"#0B7A55", "networth"], ["Card due", compactINR(cardDues), cardDues>0?(dark?"#FF8A7A":"#B4351F"):textMain, "cards"]].map(([label, value, color, go]) => (
                      <button key={label} onClick={() => { haptic(6); if (go === "cards") { setBillsSubTab("cards"); setTab("bills"); } else if (go === "bills") { setTab("bills"); } else { setPotSection(go); setTab("pot"); } }}
                        style={{ background:cardBg,border:isRetro?`2px solid ${retroLine}`:cardBorder,boxShadow:isRetro?rShadow(3):"none",borderRadius:16,padding:12,textAlign:"left",cursor:"pointer",minWidth:0,fontFamily:"inherit" }}>
                        <span style={{ display:"block",fontSize:11,color:textMute }}>{label}</span>
                        <span className={go === "bills" ? undefined : mny} style={{ display:"block",marginTop:4,fontSize:15,fontWeight:600,color,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis" }}>{value}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {/* Streak lives on the summary card as a chip, with its prompts */}
              <div style={{ height:12 }}/>

              {/* 2.0: month spend, split by category */}
              {homeV2 && (
                <div style={cardStyle}>
                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:8 }}>
                    <p style={{ margin:0,fontSize:13,fontWeight:500,color:textMain }}>{MONTH_LABELS[new Date(today + "T00:00:00").getMonth()]} spend</p>
                    <button onClick={() => { setEditingBudget(e => !e); setBudgetInput(budget || ""); }}
                      style={{ background:"none",border:"none",color:textMute,fontSize:12,cursor:"pointer",padding:0,minHeight:32,fontFamily:"inherit" }}>
                      {editingBudget ? "Cancel" : budget > 0 ? (remaining >= 0 ? `₹${remaining.toLocaleString("en-IN")} left · Edit` : `₹${Math.abs(remaining).toLocaleString("en-IN")} over · Edit`) : "Set a budget"}
                    </button>
                  </div>
                  {editingBudget && (
                    <div style={{ display:"flex",gap:8,margin:"6px 0" }}>
                      <input type="number" inputMode="decimal" value={budgetInput} onChange={e => setBudgetInput(e.target.value)} placeholder="Monthly budget ₹" aria-label="Monthly budget" style={inputStyle}/>
                      <button onClick={saveBudget} style={btnPrimary}>Save</button>
                    </div>
                  )}
                  <p style={{ margin:"4px 0 10px",fontSize:26,fontWeight:600,letterSpacing:"-0.02em",color:budget > 0 && remaining < 0 ? (dark ? "#FF8A7A" : "#B4351F") : textMain }}>
                    ₹{spent.toLocaleString("en-IN")}{budget > 0 && <span style={{ fontSize:13,fontWeight:400,color:textMute }}> / ₹{budget.toLocaleString("en-IN")}</span>}
                  </p>
                  <div role="img" aria-label={luxeSpend.length ? `Spending by category: ${luxeSpend.map(s => `${s.name} ₹${Math.round(s.v)}`).join(", ")}` : "No spending yet this month"}
                    style={isRetro ? { display:"flex",height:16,border:`2px solid ${retroLine}`,overflow:"hidden" } : { display:"flex",gap:3,height:8,borderRadius:4,overflow:"hidden" }}>
                    {luxeSpend.map(s => <div key={s.name} style={{ flex:s.v,background:s.other ? textMute : getCatAccent(s.name),borderRight:isRetro?`2px solid ${retroLine}`:undefined }}/>)}
                    {(luxeSpend.length === 0 || (budget > 0 && spent < budget)) && <div style={{ flex:luxeSpend.length === 0 ? 1 : budget - spent,background:subbg }}/>}
                  </div>
                  {spent > 0 && (() => {
                    const dim = new Date(nowIST().getFullYear(), nowIST().getMonth() + 1, 0).getDate();
                    const pace = Math.round(spent / daysElapsed * dim);
                    const over = budget > 0 && pace > budget;
                    return (
                      <p style={{ margin:"10px 0 0",fontSize:12,color:over ? (dark ? "#FBBF24" : "#B45309") : textMute }}>
                        {budget > 0 && <span style={{ fontWeight:600 }}>{Math.round(spent / budget * 100)}% used · </span>}
                        <span >₹{Math.round(spent / daysElapsed).toLocaleString("en-IN")}/day · on pace for ₹{pace.toLocaleString("en-IN")}</span>
                      </p>
                    );
                  })()}
                  {luxeSpend.length > 0 && (
                    <div style={{ display:"flex",flexWrap:"wrap",gap:"4px 12px",marginTop:10,fontSize:11,color:textMute }}>
                      {luxeSpend.map(s => (
                        <button key={s.name} onClick={() => { if (!s.other) { haptic(6); setDrillCat(s.name); } }}
                          style={{ display:"flex",alignItems:"center",gap:4,background:"none",border:"none",padding:0,color:textMute,fontSize:11,cursor:s.other ? "default" : "pointer",fontFamily:"inherit" }}>
                          <span aria-hidden="true" style={{ width:isRetro?9:7,height:isRetro?9:7,borderRadius:"50%",background:s.other ? textMute : getCatAccent(s.name),border:isRetro?`1.5px solid ${retroLine}`:undefined }}/>{s.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Budget bar */}
              {!homeV2 && budget>0 && (
                <div style={{ ...cardStyle, marginBottom:12 }}>
                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8 }}>
                    <span style={{ fontSize:13,fontWeight:600,color:textMain }}>Monthly Budget</span>
                    <button onClick={() => { setEditingBudget(e => !e); setBudgetInput(budget||""); }} style={btnSecondary}>{editingBudget?"Cancel":"Edit"}</button>
                  </div>
                  {editingBudget && (
                    <div style={{ display:"flex",gap:8,marginBottom:10 }}>
                      <input type="number" inputMode="decimal" value={budgetInput} onChange={e => setBudgetInput(e.target.value)} placeholder="Enter budget" style={inputStyle}/>
                      <button onClick={saveBudget} style={btnPrimary}>Save</button>
                    </div>
                  )}
                  <div style={{ width:"100%",height:10,borderRadius:99,overflow:"hidden",background:dark?tn("#1f2937"):"#f3f4f6" }}>
                    <div style={{ height:10,borderRadius:99,width:`${percentUsed}%`,background:percentUsed>=90?"linear-gradient(to right,#ef4444,#f97316)":"linear-gradient(to right,#6366f1,#8b5cf6)",transition:"width 0.5s" }}/>
                  </div>
                  <div style={{ display:"flex",justifyContent:"space-between",fontSize:11,color:textMute,marginTop:5 }}>
                    {/* FIX: label now clearly says "this month" */}
                    <span >₹{spent.toLocaleString("en-IN")} this month{excludedCats.length>0?" (excl. "+excludedCats.join(", ")+")":""}</span>
                    <span style={{ color:percentUsed>=100?"#ef4444":textMute,fontWeight:percentUsed>=100?600:400 }}>{percentUsed.toFixed(0)}%</span>
                  </div>
                </div>
              )}
              {!homeV2 && !budget && (
                <button onClick={() => { setEditingBudget(true); setBudgetInput(""); }}
                  style={{ ...cardStyle,width:"100%",border:`1px dashed ${border}`,background:"none",cursor:"pointer",marginBottom:12,display:"flex",alignItems:"center",justifyContent:"center",gap:6,color:textMute,fontSize:13,padding:"14px 16px" }}>
                  <PlusIcon/>Set a monthly budget
                </button>
              )}

              {/* Category budgets */}
              {catLimitRows.length > 0 && (
                <div style={{ ...cardStyle, marginBottom:12 }}>
                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10 }}>
                    <span style={{ fontSize:13,fontWeight:600,color:textMain }}>Category budgets</span>
                    <span style={{ fontSize:11,color:textMute }}>this month</span>
                  </div>
                  {catLimitRows.map(r => (
                    <div key={r.name} style={{ marginBottom:8 }}>
                      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:12,marginBottom:4,gap:8 }}>
                        <span style={{ ...getCatStyle(r.name),padding:"1px 8px",borderRadius:99,fontWeight:600,fontSize:11 }}>{r.name}</span>
                        <span style={{ color:r.pct>=100?"#ef4444":r.pct>=80?"#f59e0b":textMute,fontWeight:r.pct>=80?700:500,fontFamily:"'DM Mono',monospace" }}>
                          ₹{r.spent.toLocaleString("en-IN")} / ₹{r.limit.toLocaleString("en-IN")}
                        </span>
                      </div>
                      <div style={{ height:6,borderRadius:isRetro?0:99,background:dark?tn("#1f2937"):"#f3f4f6",overflow:"hidden" }}>
                        <div style={{ height:"100%",width:`${Math.min(100,r.pct)}%`,background:r.pct>=100?"#ef4444":r.pct>=80?"#f59e0b":getCatAccent(r.name),transition:"width 0.4s" }}/>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Stats grid (1.0 Classic only — the 2.0 spend card covers it) */}
              {!homeV2 && <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:12 }}>
                <div style={{ background:cardBg,border:cardBorder,borderRadius:R.card,padding:"14px 16px",boxShadow:cardShadow,minWidth:0,overflow:"hidden" }}>
                  <p style={{ margin:0,fontSize:11,color:textMute,fontWeight:500,marginBottom:4 }}>Spent this month</p>
                  <p style={{ margin:0,fontSize:22,fontWeight:800,fontFamily:"'DM Mono',monospace",color:percentUsed>=90?"#ef4444":textMain,letterSpacing:"-0.5px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>₹{monthlyTotal.toLocaleString("en-IN")}</p>
                  <p style={{ margin:"3px 0 0",fontSize:11,color:textMute }}>{daysElapsed} days so far</p>
                </div>
                <div style={{ background:cardBg,border:cardBorder,borderRadius:R.card,padding:"14px 16px",boxShadow:cardShadow,minWidth:0,overflow:"hidden" }}>
                  {/* FIX: shows budget remaining (monthly) or net income-expenses */}
                  <p style={{ margin:0,fontSize:11,color:textMute,fontWeight:500,marginBottom:4 }}>{budget>0?"Budget left":"Net this month"}</p>
                  <p className={budget>0?undefined:mny} style={{ margin:0,fontSize:22,fontWeight:800,fontFamily:"'DM Mono',monospace",color:(budget>0?remaining:totalIn-monthlyTotal)<0?"#ef4444":"#16a34a",letterSpacing:"-0.5px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>
                    {budget>0
                      ? (remaining>=0?"+":"")+"₹"+Math.abs(remaining).toLocaleString("en-IN")
                      : ((totalIn-monthlyTotal)>=0?"+":"")+"₹"+Math.abs(totalIn-monthlyTotal).toLocaleString("en-IN")
                    }
                  </p>
                  <p style={{ margin:"3px 0 0",fontSize:11,color:textMute }}>{budget>0?(remaining>=0?"available":"over budget"):"income - expenses"}</p>
                </div>
                {(
                <div onClick={() => { if(topCategory){haptic(8);setDrillCat(topCategory);} }}
                  style={{ background:cardBg,border:tintBorder(topCategory?(dark?tn("#374151"):"#e0e7ff"):border),borderRadius:16,padding:"14px 16px",cursor:topCategory?"pointer":"default",minWidth:0,overflow:"hidden" }}>
                  <p style={{ margin:0,fontSize:11,color:textMute,fontWeight:500,marginBottom:4 }}>Top category</p>
                  {topCategory
                    ? <><p style={{ margin:0,fontSize:16,fontWeight:700,color:textMain,display:"flex",alignItems:"center",gap:4,minWidth:0 }}>
                          <span style={{ ...getCatStyle(topCategory),padding:"2px 8px",borderRadius:99,fontSize:12,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:"100%" }}>{topCategory}</span>
                        </p>
                        <p style={{ margin:"5px 0 0",fontSize:11,color:textMute,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>₹{(allTimeCatTotals[topCategory]||0).toLocaleString("en-IN")} · tap →</p>
                      </>
                    : <p style={{ margin:0,fontSize:16,fontWeight:700,color:textMute }}>-</p>
                  }
                </div>
                )}
                {(
                <div style={{ background:cardBg,border:cardBorder,borderRadius:R.card,padding:"14px 16px",boxShadow:cardShadow,minWidth:0,overflow:"hidden" }}>
                  <p style={{ margin:0,fontSize:11,color:textMute,fontWeight:500,marginBottom:4 }}>Daily avg</p>
                  <p style={{ margin:0,fontSize:22,fontWeight:800,fontFamily:"'DM Mono',monospace",color:textMain,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>₹{dailyAvg.toLocaleString("en-IN")}</p>
                  <p style={{ margin:"3px 0 0",fontSize:11,color:textMute }}>this month</p>
                </div>
                )}
              </div>}

              {/* 2.0: recent spends (1.0 keeps "Today's spends" below) */}
              {homeV2 && (
                <RecentCard expenses={expenses} today={today} getCatAccent={getCatAccent} sourceName={sourceName}
                  onSeeAll={() => { haptic(6); setTab("expenses"); }} onEdit={item => { editExpense(item); setTab("scanvoice"); }}
                  mny={mny} cardStyle={cardStyle} textMain={textMain} textMute={textMute} border={border}
                  retroLine={isRetro ? retroLine : undefined} linkAccent={isRetro ? navAccent : undefined}/>
              )}

              {/* Today's spends */}
              {!homeV2 && (() => {
                const todayItems = grouped[today] || [];
                if (todayItems.length===0) return (
                  <div style={{ ...cardStyle,textAlign:"center",padding:"20px 16px" }}>
                    <p style={{ margin:0,fontSize:13,fontWeight:600,color:textMain }}>Nothing spent today</p>
                    <p style={{ margin:"4px 0 12px",fontSize:12,color:textMute }}>Tap below to log your first spend</p>
                    <button onClick={() => setTab("scanvoice")}
                      style={{ background:accent,color:onAccent(accent),border:"none",borderRadius:12,padding:"9px 20px",fontSize:13,fontWeight:600,cursor:"pointer",display:"inline-flex",alignItems:"center",gap:6 }}>
                      <PlusIcon/>Log a spend
                    </button>
                  </div>
                );
                const todayTotal = dailyTotal[today]||0;
                return (
                  <div style={{ background:cardBg,border:cardBorder,borderRadius:16,overflow:"hidden",marginBottom:12 }}>
                    <div style={{ padding:"12px 16px",borderBottom:`1px solid ${border}`,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                      <span style={{ fontSize:13,fontWeight:700,color:textMain }}>Today's spends</span>
                      <span style={{ fontSize:13,fontWeight:800,fontFamily:"'DM Mono',monospace",color:"#ef4444" }}>-₹{todayTotal.toLocaleString("en-IN")}</span>
                    </div>
                    {todayItems.slice(0,5).map((item,i) => (
                      <div key={item.id} style={{ display:"flex",alignItems:"center",gap:10,padding:"10px 16px",borderBottom:i<Math.min(todayItems.length,5)-1?`1px solid ${border}`:"none" }}>
                        <span style={{ fontSize:10,fontWeight:700,padding:"3px 8px",borderRadius:99,...getCatStyle(item.category),whiteSpace:"nowrap" }}>{item.category}</span>
                        <span style={{ flex:1,fontSize:12,color:textMute,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{item.note||"-"}</span>
                        <span style={{ fontSize:13,fontWeight:700,color:textMain,fontFamily:"'DM Mono',monospace",flexShrink:0 }}>₹{item.amount.toLocaleString("en-IN")}</span>
                      </div>
                    ))}
                    {todayItems.length>5 && (
                      <button onClick={() => setTab("expenses")} style={{ width:"100%",padding:"10px",background:"none",border:"none",cursor:"pointer",fontSize:12,color:dark?"#818cf8":"#4f46e5",fontWeight:600,borderTop:`1px solid ${border}` }}>
                        +{todayItems.length-5} more · View all →
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Reminders */}
              {reminders.length>0 && (
                <div style={{ marginBottom:4 }}>
                  <div style={{ display:"flex",alignItems:"center",gap:5,marginBottom:8 }}>
                    <BellIcon/><span style={{ fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:textMute }}>Upcoming payments</span>
                  </div>
                  {reminders.map(item => (
                    <ReminderBanner key={item.id} item={item} onDismiss={dismissReminder} onPay={payFromReminder} dark={dark}/>
                  ))}
                </div>
              )}


              <p style={{ textAlign:"center",fontSize:11,color:textMute,marginTop:12,marginBottom:4 }}>mySpendr · your money, your streak</p>
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              EXPENSES TAB
          ════════════════════════════════════════════════════════════════ */}
          {!travelMode.active && tab==="expenses" && (
            <>
              {/* Search & filter */}
              <div style={{ ...cardStyle, marginBottom:12, padding:"10px 14px" }}>
                <div style={{ display:"flex",gap:8,alignItems:"center" }}>
                  <div style={{ position:"relative",flex:1 }}>
                    <span style={{ position:"absolute",left:10,top:"50%",transform:"translateY(-50%)",fontSize:13,color:textMute,pointerEvents:"none" }}><Glyph d={ICON_PATHS.search} size={15}/></span>
                    <input value={expenseQuery} onChange={e => setExpenseQuery(e.target.value)} placeholder="Search note, category, trip…"
                      style={{ ...inputStyle,paddingLeft:28,fontSize:13 }}/>
                  </div>
                  <button onClick={() => setShowExpenseFilters(o => !o)}
                    style={{ ...btnSecondary,padding:"8px 10px",display:"flex",alignItems:"center",gap:4,
                      color:(filterCat!=="all"||filterMin!==""||filterMax!=="")?accent:btnSecondary.color,
                      border:(filterCat!=="all"||filterMin!==""||filterMax!=="")&&isRetro?`2.5px solid ${accent}`:btnSecondary.border }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                  </button>
                  <button onClick={() => setSearchAllMonths(v => !v)} title="Search every month, not just the selected one" aria-label="Search every month, not just the selected one"
                    style={{ ...btnSecondary,padding:"8px 10px",fontSize:12,whiteSpace:"nowrap",color:searchAllMonths?accent:btnSecondary.color,border:searchAllMonths&&isRetro?`2.5px solid ${accent}`:btnSecondary.border }}>
                    {searchAllMonths ? "All months ✓" : "All months"}
                  </button>
                  {expenseFiltersActive && (
                    <button onClick={clearExpenseFilters} style={{ ...btnSecondary,padding:"8px 10px",fontSize:12 }}>Clear</button>
                  )}
                </div>
                {showExpenseFilters && (
                  <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,marginTop:10 }}>
                    <div>
                      <label style={{ display:"block",fontSize:10,fontWeight:600,color:textMute,marginBottom:4 }}>Category</label>
                      <select value={filterCat} onChange={e => setFilterCat(e.target.value)} style={{ ...inputStyle,fontSize:12,padding:"7px 8px" }}>
                        <option value="all">All</option>
                        {categories.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={{ display:"block",fontSize:10,fontWeight:600,color:textMute,marginBottom:4 }}>Min ₹</label>
                      <input type="number" inputMode="decimal" value={filterMin} onChange={e => setFilterMin(e.target.value)} placeholder="0" min="0"
                        style={{ ...inputStyle,fontSize:12,padding:"7px 8px" }}/>
                    </div>
                    <div>
                      <label style={{ display:"block",fontSize:10,fontWeight:600,color:textMute,marginBottom:4 }}>Max ₹</label>
                      <input type="number" inputMode="decimal" value={filterMax} onChange={e => setFilterMax(e.target.value)} placeholder="Any" min="0"
                        style={{ ...inputStyle,fontSize:12,padding:"7px 8px" }}/>
                    </div>
                  </div>
                )}
              </div>

              {/* ── Period selector card ── */}
              <div style={{ background:cardBg,border:cardBorder,borderRadius:16,padding:"12px 14px",marginBottom:12 }}>
                {/* Row 1: Month + Day dropdowns */}
                <div style={{ display:"flex",gap:8,marginBottom:periodExpenses.length>0?10:0 }}>
                  {/* Month */}
                  <div style={{ flex:"0 0 56%" }}>
                    <label style={{ display:"block",fontSize:10,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:textMute,marginBottom:5 }}>Month</label>
                    <select
                      value={viewMonth}
                      onChange={e => setViewMonth(e.target.value)}
                      style={{ background:dark?tn("#1f2937"):"#f8fafc",border:`1px solid ${viewMonth!==currentYM?(dark?"#818cf8":"#6366f1"):inputBorder}`,color:textMain,borderRadius:10,padding:"8px 10px",fontSize:13,fontWeight:600,outline:"none",width:"100%",cursor:"pointer",boxSizing:"border-box" }}
                    >
                      {availableMonths.map(ym => {
                        const [yr, mo] = ym.split("-");
                        const label = `${MONTH_LABELS[Number(mo)-1]} ${yr}`;
                        const isCur = ym === currentYM;
                        return <option key={ym} value={ym}>{isCur ? `★ ${label}` : label}</option>;
                      })}
                    </select>
                  </div>
                  {/* Day - always show, disable when no data */}
                  <div style={{ flex:1 }}>
                    <label style={{ display:"block",fontSize:10,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:textMute,marginBottom:5 }}>Day</label>
                    <select
                      value={viewDay}
                      onChange={e => setViewDay(e.target.value)}
                      disabled={availableDays.length===0}
                      style={{ background:dark?tn("#1f2937"):"#f8fafc",border:`1px solid ${viewDay!=="all"?(dark?"#818cf8":"#6366f1"):inputBorder}`,color:availableDays.length===0?textMute:textMain,borderRadius:10,padding:"8px 10px",fontSize:13,fontWeight:600,outline:"none",width:"100%",cursor:availableDays.length===0?"not-allowed":"pointer",opacity:availableDays.length===0?0.5:1,boxSizing:"border-box" }}
                    >
                      <option value="all">All days</option>
                      {availableDays.map(d => (
                        <option key={d} value={d}>{formatDate(d)}{d===today?" ★":""}</option>
                      ))}
                    </select>
                  </div>
                  {/* Back-to-current button */}
                  {viewMonth !== currentYM && (
                    <div style={{ display:"flex",flexDirection:"column",justifyContent:"flex-end" }}>
                      <button
                        onClick={() => { setViewMonth(currentYM); setViewDay("all"); }}
                        title="Back to current month" aria-label="Back to current month"
                        style={{ background:dark?"rgba(129,140,248,0.15)":"rgba(99,102,241,0.1)",border:`1px solid ${dark?"rgba(129,140,248,0.3)":"rgba(99,102,241,0.25)"}`,borderRadius:10,padding:"8px 10px",cursor:"pointer",fontSize:12,color:dark?"#818cf8":"#4f46e5",fontWeight:700,whiteSpace:"nowrap" }}
                      >
                        Now
                      </button>
                    </div>
                  )}
                </div>
                {/* Row 2: Summary strip */}
                {searchedExpenses.length > 0 && (
                  <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",background:dark?"rgba(239,68,68,0.06)":"rgba(239,68,68,0.04)",border:`1px solid ${dark?"rgba(239,68,68,0.15)":"rgba(239,68,68,0.1)"}`,borderRadius:8,padding:"7px 12px" }}>
                    <div style={{ display:"flex",alignItems:"center",gap:6 }}>
                      <span style={{ fontSize:12,fontWeight:700,color:dark?"#f9fafb":tn("#111827") }}>
                        {searchAllMonths && expenseFiltersActive ? "All months" : viewDay !== "all"
                          ? formatDate(viewDay)
                          : (() => { const [yr,mo] = viewMonth.split("-"); return `${MONTH_LABELS[Number(mo)-1]} ${yr}`; })()
                        }
                      </span>
                      <span style={{ fontSize:11,color:textMute }}>· {searchedExpenses.length} item{searchedExpenses.length!==1?"s":""}{expenseFiltersActive?` of ${periodExpenses.length}`:""}</span>
                    </div>
                    <span style={{ fontSize:14,fontWeight:800,fontFamily:"'DM Mono',monospace",color:"#ef4444",letterSpacing:"-0.5px" }}>
                      -₹{searchedExpenses.reduce((s,e)=>s+e.amount,0).toLocaleString("en-IN")}
                    </span>
                  </div>
                )}
              </div>

              {/* Monthly report for the selected month */}
              <MonthlyReport month={viewMonth} expenses={expenses} pot={pot} banks={banks} cards={cards} excludedCats={excludedCats}
                getCatAccent={getCatAccent} getCatStyle={getCatStyle} open={reportOpen} setOpen={setReportOpen}
                dark={dark} cardBg={cardBg} border={border} textMain={textMain} textMute={textMute} isRetro={isRetro} mny={mny} showToast={showToast} accent={accent}/>

              {/* Category donut - scoped to selected period */}
              <CategoryBubbles categories={categories} catTotals={catTotals} getCatStyle={getCatStyle} getCatAccent={getCatAccent} onSelect={name => { setDrillCat(name); }} dark={dark} cardBg={cardBg} border={border} textMute={textMute} open={catDropdownOpen} setOpen={setCatDropdownOpen} isRetro={isRetro}/>

              {/* Expense list - scoped to selected period + search/filter */}
              {searchedExpenses.length===0
                ? <div style={{ ...cardStyle,textAlign:"center",padding:40 }}>
                    <div style={{ margin:"0 0 8px" }}><IconTile d={ICON_PATHS.receipt} size={44}/></div>
                    <p style={{ color:textMain,margin:0,fontSize:14,fontWeight:600 }}>
                      {expenses.length===0 ? "No expenses yet" : expenseFiltersActive ? "No expenses match your search" : "No expenses for this period"}
                    </p>
                    <p style={{ color:textMute,margin:"4px 0 0",fontSize:12 }}>
                      {expenses.length===0 ? "Tap + to log your first expense" : expenseFiltersActive ? "Try a different search or clear filters" : "Try a different month or day above"}
                    </p>
                  </div>
                : <ExpenseDateList grouped={grouped} dailyTotal={dailyTotal} today={today} dark={dark} cardBg={cardBg} border={border} subbg={subbg} textMute={textMute} getCatStyle={getCatStyle}
                    editExpense={item => { editExpense(item); setTab("scanvoice"); }} expandAll={expenseFiltersActive}
                    deleteExpense={deleteExpense} setDrillCat={setDrillCat} isRetro={isRetro} onRefund={refundExpense}/>
              }
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              POT TAB
          ════════════════════════════════════════════════════════════════ */}
          {!travelMode.active && tab==="pot" && (
            <>
              {(
              <div style={{ display:"flex",gap:4,marginBottom:12,background:subbg,borderRadius:12,padding:4,border:cardBorder }}>
                {[["usable","Usable"],["networth","Net Worth"],["goals","Goals"],["income","Income"]].map(([k,label]) => (
                  <button key={k} onClick={() => setPotSection(k)}
                    style={{ flex:1,padding:"7px 0",borderRadius:isRetro?0:9,border:"none",cursor:"pointer",fontSize:12,fontWeight:600,background:potSection===k?cardBg:"transparent",color:potSection===k?textMain:textMute,boxShadow:potSection===k?"0 1px 4px rgba(0,0,0,0.08)":"none",transition:"all 0.2s" }}>
                    {label}
                  </button>
                ))}
              </div>
              )}

              {potSection==="usable" && (
                <>
                  {isLuxe ? (
                  <div style={{ ...cardStyle,background:"linear-gradient(125deg,#EDEDF0 0%,#B9BAC0 38%,#E4E5E9 62%,#A3A4AA 100%)",border:"none",color:"#0A0A0B",padding:20 }}>
                    <p style={{ margin:0,fontSize:11,fontWeight:600,letterSpacing:"0.2em",textTransform:"uppercase",color:"#3A3A40" }}>Usable money</p>
                    <p className={mny} style={{ margin:"6px 0 0",fontSize:34,fontWeight:600,letterSpacing:"-0.03em",lineHeight:1.1,color:usableTotal<0?"#9B1C1C":"#0A0A0B" }}>{usableTotal<0?"-":""}₹{Math.abs(usableTotal).toLocaleString("en-IN")}</p>
                    <p style={{ margin:"6px 0 0",fontSize:12,color:"#3A3A40" }}>Cash + {banks.length} bank account{banks.length===1?"":"s"}</p>
                  </div>
                  ) : (
                  <div style={{ ...cardStyle,background:dark?"linear-gradient(135deg,#111827,#1c1410)":"linear-gradient(135deg,#fffbeb,#fef3c7)",border:dark?"1px solid #292117":"1px solid #fde68a",display:"flex",flexDirection:"column",alignItems:"center",padding:"24px 16px 16px",gap:10 }}>
                    <MoneyBag fillPercent={usableFillPct} amount={usableTotal} size="lg"/>
                    <p className={`mpulse${mny?" "+mny:""}`} style={{ fontSize:26,fontWeight:800,fontFamily:"'DM Mono',monospace",color:usableTotal<=0?"#ef4444":"#f59e0b",letterSpacing:"-1.5px",margin:0 }}>
                      ₹{usableTotal.toLocaleString("en-IN")}
                    </p>
                    <div style={{ width:"100%",maxWidth:280 }}><div style={{ width:"100%",height:8,borderRadius:99,overflow:"hidden",background:dark?tn("#1f2937"):"#fde68a" }}><div style={{ height:8,borderRadius:99,width:`${usableFillPct}%`,background:"linear-gradient(to right,#f97316,#fbbf24)",transition:"width 0.7s ease" }}/></div></div>
                  </div>
                  )}
                  {/* Cash row */}
                  <div style={cardStyle}>
                    <div style={{ display:"flex",alignItems:"center",gap:10,marginBottom:cashMode?10:0 }}>
                      <div style={{ width:10,height:10,borderRadius:"50%",background:"#16a34a" }}/>
                      <span style={{ flex:1,fontSize:14,fontWeight:600 }}>Cash in Hand</span>
                      <span className={mny} style={{ fontSize:18,fontWeight:800,fontFamily:"'DM Mono',monospace",color:"#16a34a" }}>₹{(Number(pot.usableCash)||0).toLocaleString("en-IN")}</span>
                      <div style={{ display:"flex",gap:4 }}>
                        <button onClick={() => setCashMode(cashMode==="add"?null:"add")} style={{ width:30,height:30,borderRadius:8,border:"none",cursor:"pointer",fontSize:18,fontWeight:700,background:cashMode==="add"?"#16a34a":(dark?tn("#1f2937"):"#f0fdf4"),color:cashMode==="add"?"#fff":(dark?"#34d399":"#16a34a"),lineHeight:1 }}>+</button>
                        <button onClick={() => setCashMode(cashMode==="minus"?null:"minus")} style={{ width:30,height:30,borderRadius:8,border:"none",cursor:"pointer",fontSize:18,fontWeight:700,background:cashMode==="minus"?"#dc2626":(dark?tn("#1f2937"):"#fff1f2"),color:cashMode==="minus"?"#fff":(dark?"#f87171":"#dc2626"),lineHeight:1 }}>-</button>
                      </div>
                    </div>
                    {cashMode && (
                      <div style={{ display:"flex",gap:6,alignItems:"center" }}>
                        <input type="number" inputMode="decimal" value={cashAdj} onChange={e => setCashAdj(e.target.value)} placeholder={`₹ to ${cashMode}`} style={{ ...inputStyle,flex:1 }} autoFocus
                          onKeyDown={e => { if(e.key==="Enter"){quickAdjust("usableCash",cashMode,cashAdj);setCashAdj("");setCashMode(null);} }}/>
                        <button onClick={() => { quickAdjust("usableCash",cashMode,cashAdj);setCashAdj("");setCashMode(null); }} style={{ ...btnPrimary,padding:"8px 14px",background:cashMode==="add"?"#16a34a":"#dc2626" }}>{cashMode==="add"?"+":"-"}</button>
                        <button onClick={() => { setCashMode(null);setCashAdj(""); }} style={{ ...btnSecondary,padding:"8px 10px" }}>✕</button>
                      </div>
                    )}
                  </div>
                  {/* Per-bank balance cards + Bank Manager */}
                  {banks.map(bk => {
                    const bkMode = bankMode && bankMode.id===bk.id ? bankMode.dir : null;
                    return (
                      <div key={bk.id} style={{ ...cardStyle,border:bk.isDefault?tintBorder(dark?"#1e3a8a":"#bfdbfe"):cardStyle.border }}>
                        <div style={{ display:"flex",alignItems:"center",gap:10,marginBottom:bkMode?10:0 }}>
                          <div style={{ width:10,height:10,borderRadius:"50%",background:"#2563eb",flexShrink:0 }}/>
                          <div style={{ flex:1,minWidth:0 }}>
                            <span style={{ fontSize:14,fontWeight:700,color:dark?"#f9fafb":tn("#111827") }}>{bk.name}</span>
                            {bk.isDefault && <span style={{ marginLeft:6,fontSize:10,fontWeight:700,padding:"1px 6px",borderRadius:99,background:dark?"#172554":"#dbeafe",color:dark?"#93c5fd":"#1d4ed8" }}>DEFAULT</span>}
                          </div>
                          <span className={mny} style={{ fontSize:18,fontWeight:800,fontFamily:"'DM Mono',monospace",color:"#2563eb" }}>₹{(Number(bk.balance)||0).toLocaleString("en-IN")}</span>
                          <div style={{ display:"flex",gap:4 }}>
                            <button onClick={() => setBankMode(bkMode==="add"?null:{id:bk.id,dir:"add"})} style={{ width:30,height:30,borderRadius:8,border:"none",cursor:"pointer",fontSize:18,fontWeight:700,background:bkMode==="add"?"#16a34a":(dark?tn("#1f2937"):"#f0fdf4"),color:bkMode==="add"?"#fff":(dark?"#34d399":"#16a34a"),lineHeight:1 }}>+</button>
                            <button onClick={() => setBankMode(bkMode==="minus"?null:{id:bk.id,dir:"minus"})} style={{ width:30,height:30,borderRadius:8,border:"none",cursor:"pointer",fontSize:18,fontWeight:700,background:bkMode==="minus"?"#dc2626":(dark?tn("#1f2937"):"#fff1f2"),color:bkMode==="minus"?"#fff":(dark?"#f87171":"#dc2626"),lineHeight:1 }}>-</button>
                          </div>
                        </div>
                        {bkMode && (
                          <div style={{ display:"flex",gap:6,alignItems:"center" }}>
                            <input type="number" inputMode="decimal" value={bankAdj} onChange={e => setBankAdj(e.target.value)} placeholder={`₹ to ${bkMode}`} style={{ ...inputStyle,flex:1 }} autoFocus
                              onKeyDown={e => { if(e.key==="Enter"){ adjustBankBalanceDirect(bk.id,bkMode,bankAdj);setBankAdj("");setBankMode(null); } }}/>
                            <button onClick={() => { adjustBankBalanceDirect(bk.id,bkMode,bankAdj);setBankAdj("");setBankMode(null); }} style={{ ...btnPrimary,padding:"8px 14px",background:bkMode==="add"?"#16a34a":"#dc2626" }}>{bkMode==="add"?"+":"-"}</button>
                            <button onClick={() => { setBankMode(null);setBankAdj(""); }} style={{ ...btnSecondary,padding:"8px 10px" }}>✕</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {/* Move money: transfers between accounts, refunds/cashback in */}
                  <div style={cardStyle}>
                    <div style={{ display:"flex",alignItems:"center",gap:8,flexWrap:"wrap" }}>
                      <span style={{ fontSize:13,fontWeight:700,color:textMain,flex:1 }}>Move money</span>
                      <button onClick={() => openXfer("transfer")} style={{ ...btnSecondary,padding:"5px 10px",fontSize:12,color:xfer.mode==="transfer"?accent:btnSecondary.color }}>⇄ Transfer</button>
                      <button onClick={() => openXfer("in")} style={{ ...btnSecondary,padding:"5px 10px",fontSize:12,color:xfer.mode==="in"?accent:btnSecondary.color }}>⬇ Refund / cashback</button>
                    </div>
                    {xfer.mode && (
                      <div style={{ marginTop:12 }}>
                        <div style={{ display:"grid",gridTemplateColumns:xfer.mode==="transfer"?"1fr 1fr":"1fr",gap:8,marginBottom:8 }}>
                          {xfer.mode === "transfer" && (
                            <label style={{ display:"flex",flexDirection:"column",gap:3,fontSize:11,fontWeight:600,color:textMute }}>From
                              <select value={xfer.from} onChange={e => setXfer(x => ({ ...x, from:e.target.value }))} style={inputStyle}>
                                {[...banks.map(b => ({ id:`bank:${b.id}`, label:`${b.name} · ₹${(Number(b.balance)||0).toLocaleString("en-IN")}` })), { id:"cash", label:`Cash · ₹${(Number(pot.usableCash)||0).toLocaleString("en-IN")}` }]
                                  .map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                              </select>
                            </label>
                          )}
                          <label style={{ display:"flex",flexDirection:"column",gap:3,fontSize:11,fontWeight:600,color:textMute }}>{xfer.mode === "transfer" ? "To" : "Money arrived in"}
                            <select value={xfer.to} onChange={e => setXfer(x => ({ ...x, to:e.target.value }))} style={inputStyle}>
                              <option value="">— pick —</option>
                              {[...banks.map(b => ({ id:`bank:${b.id}`, label:b.name })), { id:"cash", label:"Cash" }, ...(xfer.mode === "in" ? cards.map(c => ({ id:`card:${c.id}`, label:`${c.name} (lowers card dues)` })) : [])]
                                .map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                            </select>
                          </label>
                        </div>
                        <div style={{ display:"flex",gap:8 }}>
                          <input type="number" inputMode="decimal" value={xfer.amt} onChange={e => setXfer(x => ({ ...x, amt:e.target.value }))} placeholder="Amount ₹" aria-label="Amount" style={{ ...inputStyle,width:120 }}/>
                          <input value={xfer.note} onChange={e => setXfer(x => ({ ...x, note:e.target.value }))} placeholder={xfer.mode === "transfer" ? "Note (e.g. ATM withdrawal)" : "Note (e.g. Amazon refund)"} aria-label="Note" style={{ ...inputStyle,flex:1 }}/>
                        </div>
                        <button onClick={submitXfer} style={{ ...btnPrimary,width:"100%",marginTop:8 }}>{xfer.mode === "transfer" ? "Move money" : "Add money"}</button>
                        <p style={{ margin:"6px 0 0",fontSize:10,color:textMute }}>
                          {xfer.mode === "transfer" ? "Moves money between your own accounts. Not an expense." : "For a refund on a specific expense, use ↩ on that expense in the Expenses list instead."}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Bank Manager */}
                  <div style={{ ...cardStyle,marginBottom:12 }}>
                    <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:12 }}>
                      <BankIcon/>
                      <span style={{ fontSize:13,fontWeight:700,color:textMain }}>Manage Banks</span>
                      <button onClick={() => { setBankEditId(null);setBankFormName("");setBankFormBalance(""); setShowBankManager(s=>!s); }}
                        style={{ marginLeft:"auto",...btnSecondary,padding:"5px 12px",fontSize:12,display:"flex",alignItems:"center",gap:4 }}>
                        {showBankManager?"Done":<><PlusIcon/>Add Bank</>}
                      </button>
                    </div>
                    {showBankManager && (
                      <div style={{ marginBottom:12,paddingBottom:12,borderBottom:`1px solid ${border}` }}>
                        <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
                          <input value={bankFormName} onChange={e => setBankFormName(e.target.value)} placeholder="Bank name" style={inputStyle}/>
                          <input type="number" inputMode="decimal" value={bankFormBalance} onChange={e => setBankFormBalance(e.target.value)} placeholder="Balance ₹" style={inputStyle}/>
                        </div>
                        {bankEditId && <>
                          <input value={bankFormLast4} onChange={e => setBankFormLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="Last 4 digits of the card (optional)" aria-label="Last 4 digits" style={{ ...inputStyle,marginBottom:8 }}/>
                          <FinishPicker value={bankFormFinish} onChange={setBankFormFinish} kind="bank" name={bankFormName} textMute={textMute}/>
                        </>}
                        <div style={{ display:"flex",gap:8 }}>
                          <button onClick={saveBank} style={{ ...btnPrimary,flex:1 }}>{bankEditId?"Update":"Add Bank"}</button>
                          {bankEditId && <button onClick={() => { setBankEditId(null);setBankFormName("");setBankFormBalance(""); }} style={btnSecondary}>Cancel</button>}
                        </div>
                      </div>
                    )}
                    {banks.map((bk,i) => (
                      <div key={bk.id} style={{ display:"flex",alignItems:"center",gap:10,padding:"8px 0",borderBottom:i<banks.length-1?`1px solid ${border}`:"none" }}>
                        <div style={{ flex:1,minWidth:0 }}>
                          <span style={{ fontSize:13,fontWeight:600,color:textMain }}>{bk.name}</span>
                          {bk.isDefault && <span style={{ marginLeft:6,fontSize:10,fontWeight:700,padding:"1px 6px",borderRadius:99,background:dark?"#172554":"#dbeafe",color:dark?"#93c5fd":"#1d4ed8" }}>DEFAULT</span>}
                          <p className={mny} style={{ margin:"2px 0 0",fontSize:12,fontFamily:"'DM Mono',monospace",color:"#2563eb" }}>₹{(Number(bk.balance)||0).toLocaleString("en-IN")}</p>
                        </div>
                        <div style={{ display:"flex",gap:5,flexShrink:0 }}>
                          {!bk.isDefault && (
                            <button onClick={() => { setDefaultBank(bk.id); }} title="Set as default" aria-label="Set as default"
                              style={{ padding:"4px 8px",borderRadius:8,border:`1px solid ${dark?tn("#374151"):"#e5e7eb"}`,background:"none",cursor:"pointer",fontSize:11,color:textMute,fontWeight:600 }}>★ Default</button>
                          )}
                          <button onClick={() => { setBankEditId(bk.id);setBankFormName(bk.name);setBankFormBalance(bk.balance||"");setBankFormLast4(bk.last4||"");setBankFormFinish(bk.finish||"");setShowBankManager(true); }} style={btnDanger} aria-label={`Edit ${bk.name}`}><EditIcon/></button>
                          <button onClick={() => deleteBank(bk.id)} style={btnDanger} aria-label="Delete"><TrashIcon/></button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ ...cardStyle,display:"flex",justifyContent:"space-between",alignItems:"center" }}><span style={{ fontSize:13,color:textMute }}>Total Usable</span><span className={mny} style={{ fontSize:20,fontWeight:800,color:isLuxe?textMain:"#f59e0b",fontFamily:"'DM Mono',monospace" }}>₹{usableTotal.toLocaleString("en-IN")}</span></div>
                  <div style={{ ...cardStyle,background:dark?tn("#0a1628"):"#f0fdf4",border:tintBorder(dark?tn("#1e3a5f"):"#bbf7d0") }}>
                    <p style={{ margin:"0 0 4px",fontSize:12,color:textMute }}>After all expenses this month</p>
                    <p className={mny} style={{ margin:0,fontSize:22,fontWeight:800,fontFamily:"'DM Mono',monospace",color:usableTotal-monthlyTotal>=0?"#16a34a":"#ef4444" }}>₹{(usableTotal-monthlyTotal).toLocaleString("en-IN")}</p>
                    <p style={{ margin:"4px 0 0",fontSize:11,color:textMute }}>Spent ₹{monthlyTotal.toLocaleString("en-IN")} this month</p>
                  </div>
                  {/* Activity log */}
                  <div style={cardStyle}>
                    <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8,gap:8 }}>
                      <span style={{ fontSize:13,fontWeight:700,color:textMain }}>Activity</span>
                      <span style={{ fontSize:11,color:textMute }}>adjustments, transfers, refunds, payments</span>
                    </div>
                    {activity.length === 0
                      ? <p style={{ margin:0,fontSize:12,color:textMute }}>Nothing yet. Manual balance changes, transfers, refunds and card payments show up here.</p>
                      : activity.slice(0, activityLimit).map((a, i) => (
                          <div key={a.id} style={{ display:"flex",alignItems:"center",gap:10,padding:"7px 0",borderTop:i===0?"none":`1px solid ${border}` }}>
                            <span aria-hidden="true" style={{ width:20,display:"flex",justifyContent:"center",color:textMute }}><Glyph d={ICON_PATHS[ACTIVITY_META[a.kind]?.icon] || ICON_PATHS.repeat} size={16}/></span>
                            <div style={{ flex:1,minWidth:0 }}>
                              <p style={{ margin:0,fontSize:12,fontWeight:600,color:textMain,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{activityText(a)}</p>
                              <p style={{ margin:0,fontSize:11,color:textMute,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{a.date ? formatDate(a.date) : ""}{a.note ? ` · ${a.note}` : ""}</p>
                            </div>
                            <span className={mny} style={{ fontSize:13,fontWeight:700,fontFamily:"'DM Mono',monospace",color:textMain }}>₹{a.amount.toLocaleString("en-IN")}</span>
                          </div>
                        ))}
                    {activity.length > activityLimit && (
                      <button onClick={() => setActivityLimit(l => l + 30)} style={{ ...btnSecondary,width:"100%",marginTop:8,fontSize:12 }}>Show more</button>
                    )}
                  </div>
                </>
              )}

              {potSection==="networth" && (
                <>
                  {isLuxe ? (
                  <div style={{ ...cardStyle,background:TIERS[tier].card,border:"none",color:TIERS[tier].ink,padding:20 }}>
                    <p style={{ margin:0,fontSize:11,fontWeight:600,letterSpacing:"0.2em",textTransform:"uppercase",color:TIERS[tier].sub }}>Net worth · {TIERS[tier].name}</p>
                    <p className={mny} style={{ margin:"6px 0 0",fontSize:34,fontWeight:600,letterSpacing:"-0.03em",lineHeight:1.1 }}>{netWorthTotal<0?"-":""}₹{Math.abs(netWorthTotal).toLocaleString("en-IN")}</p>
                    <p className={mny} style={{ margin:"6px 0 0",fontSize:12,color:TIERS[tier].sub }}>
                      {nwHistory[prevMonthKey] != null
                        ? `${netWorthTotal - nwHistory[prevMonthKey] >= 0 ? "+" : "−"} ₹${Math.abs(Math.round(netWorthTotal - nwHistory[prevMonthKey])).toLocaleString("en-IN")} since last month`
                        : "Usable money + savings + investments + gold − card dues"}
                    </p>
                  </div>
                  ) : (
                  <div style={{ ...cardStyle,background:dark?"linear-gradient(135deg,#111827,#1a1028)":"linear-gradient(135deg,#faf5ff,#ede9fe)",border:tintBorder(dark?"#2e1065":"#ddd6fe"),display:"flex",flexDirection:"column",alignItems:"center",padding:"24px 16px 16px",gap:10 }}>
                    <MoneyBag fillPercent={nwFillActual} amount={netWorthTotal} size="lg"/>
                    <p className={`mpulse${mny?" "+mny:""}`} style={{ fontSize:30,fontWeight:800,fontFamily:"'DM Mono',monospace",color:"#7c3aed",letterSpacing:"-1.5px",margin:0 }}>{netWorthTotal<0?"-":""}₹{Math.abs(netWorthTotal).toLocaleString("en-IN")}</p>
                    <div style={{ width:"100%",maxWidth:280 }}><div style={{ width:"100%",height:8,borderRadius:99,overflow:"hidden",background:dark?tn("#1f2937"):"#ddd6fe" }}><div style={{ height:8,borderRadius:99,width:`${nwFillActual}%`,background:"linear-gradient(to right,#7c3aed,#a78bfa)",transition:"width 0.7s ease" }}/></div></div>
                  </div>
                  )}
                  <div style={cardStyle}>
                    <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:14 }}><TrendIcon/><span style={{ fontSize:14,fontWeight:700 }}>Breakdown</span></div>
                    {[["usableCash","Cash in Hand","#16a34a"],["savings","Savings / FD","#7c3aed"],["investments","Investments","#db2777"]].map(([field,label,color]) => (
                      <div key={field} style={{ display:"flex",alignItems:"center",gap:10,marginBottom:10 }}>
                        <div style={{ width:10,height:10,borderRadius:"50%",background:color,flexShrink:0 }}/>
                        <span style={{ flex:1,fontSize:13 }}>{label}</span>
                        <span className={mny} style={{ fontSize:13,fontWeight:700,color,minWidth:90,textAlign:"right" }}>₹{(Number(pot[field])||0).toLocaleString("en-IN")}</span>
                      </div>
                    ))}
                    {allocatedToGoals > 0 && (
                      <div style={{ display:"flex",alignItems:"center",gap:10,marginBottom:10,paddingLeft:20 }}>
                        <span style={{ flex:1,fontSize:11,color:textMute }}>↳ committed to goals</span>
                        <span className={mny} style={{ fontSize:11,fontWeight:600,color:textMute,minWidth:90,textAlign:"right" }}>₹{allocatedToGoals.toLocaleString("en-IN")}</span>
                      </div>
                    )}
                    <div style={{ display:"flex",alignItems:"center",gap:10,marginBottom:10 }}>
                      <div style={{ width:10,height:10,borderRadius:"50%",background:"#2563eb",flexShrink:0 }}/>
                      <span style={{ flex:1,fontSize:13 }}>Bank Balance</span>
                      <span className={mny} style={{ fontSize:13,fontWeight:700,color:"#2563eb",minWidth:90,textAlign:"right" }}>₹{totalBankBalance.toLocaleString("en-IN")}</span>
                    </div>
                    {cardDues > 0 && (
                      <div style={{ display:"flex",alignItems:"center",gap:10,marginBottom:10 }}>
                        <div style={{ width:10,height:10,borderRadius:"50%",background:"#ef4444",flexShrink:0 }}/>
                        <span style={{ flex:1,fontSize:13 }}>Credit card dues</span>
                        <span className={mny} style={{ fontSize:13,fontWeight:700,color:"#ef4444",minWidth:90,textAlign:"right" }}>-₹{cardDues.toLocaleString("en-IN")}</span>
                      </div>
                    )}
                    <div style={{ display:"flex",justifyContent:"space-between",paddingTop:10,marginTop:4,borderTop:`1px solid ${border}` }}><span style={{ fontSize:13,color:textMute,fontWeight:600 }}>Total Net Worth</span><span className={mny} style={{ fontSize:20,fontWeight:800,color:"#7c3aed",fontFamily:"'DM Mono',monospace" }}>₹{netWorthTotal.toLocaleString("en-IN")}</span></div>
                  </div>
                  <NetWorthHistory history={nwHistory} cardStyle={cardStyle} textMain={textMain} textMute={textMute} mny={mny}/>
                  <div style={cardStyle}>
                    <p style={{ margin:"0 0 4px",fontSize:13,fontWeight:700 }}>Update Savings / Investments / Gold</p>
                    <p style={{ margin:"0 0 12px",fontSize:11,color:textMute }}>Type the new total and tap Save. Increasing moves money out of your default bank; decreasing moves it back.</p>
                    {[["savings","Savings / FD","#7c3aed"],["investments","Investments","#db2777"]].map(([field,label,color]) => (
                      <div key={field} style={{ display:"flex",gap:8,alignItems:"center",marginBottom:10 }}>
                        <div style={{ width:8,height:8,borderRadius:"50%",background:color,flexShrink:0 }}/>
                        <span style={{ flex:1,fontSize:13 }}>{label}</span>
                        <input type="number" inputMode="decimal" value={nwDraft[field] !== undefined ? nwDraft[field] : (pot[field]||"")}
                          onChange={e => setNwDraft(d => ({ ...d, [field]: e.target.value }))}
                          onKeyDown={e => { if (e.key === "Enter") commitNW(field); }}
                          placeholder="₹0" style={{ ...inputStyle,width:120,textAlign:"right",fontWeight:700,color }}/>
                        {nwDraft[field] !== undefined && (
                          <>
                            <button onClick={() => commitNW(field)} style={{ ...btnPrimary,padding:"8px 12px",fontSize:12 }}>Save</button>
                            <button onClick={() => setNwDraft(d => { const n = { ...d }; delete n[field]; return n; })} style={{ ...btnSecondary,padding:"8px 10px",fontSize:12 }}>✕</button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {potSection==="goals" && (
                <>
                  {/* Short-term goals: a trip, a gadget, a deposit. Money is
                      genuinely moved out of spendable balance into savings and
                      earmarked, so the "usable" figure reflects what's really
                      free to spend. */}
                  <div style={{ ...cardStyle,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                    <div>
                      <p style={{ margin:0,fontSize:11,fontWeight:600,textTransform:"uppercase",letterSpacing:"0.08em",color:textMute }}>Set aside for goals</p>
                      <p className={mny} style={{ margin:"4px 0 0",fontSize:26,fontWeight:800,fontFamily:"'DM Mono',monospace",color:accent,letterSpacing:"-1px" }}>
                        ₹{allocatedToGoals.toLocaleString("en-IN")}
                      </p>
                      <p className={mny} style={{ margin:"3px 0 0",fontSize:11,color:textMute }}>
                        across {goals.length} goal{goals.length===1?"":"s"} · ₹{unallocatedSavings.toLocaleString("en-IN")} savings free
                      </p>
                    </div>
                    <IconTile d={ICON_PATHS.target} size={44}/>
                  </div>
                  <SavingsGoals goals={goals} dark={dark} cardBg={cardBg} border={border} textMute={textMute} textMain={textMain} subbg={subbg} inputBg={inputBg} inputBorder={inputBorder} today={today} isRetro={isRetro}
                    showGoalForm={showGoalForm} setShowGoalForm={setShowGoalForm} goalName={goalName} setGoalName={setGoalName} goalTarget={goalTarget} setGoalTarget={setGoalTarget}
                    goalDeadline={goalDeadline} setGoalDeadline={setGoalDeadline} goalEditId={goalEditId} setGoalEditId={setGoalEditId}
                    saveGoal={saveGoal} deleteGoal={deleteGoal} editGoal={editGoal} accent={accent}
                    banks={banks} usableCash={Number(pot.usableCash)||0} unallocatedSavings={unallocatedSavings} allocatedToGoals={allocatedToGoals}
                    goalFundId={goalFundId} goalFundAmt={goalFundAmt} setGoalFundAmt={setGoalFundAmt}
                    goalFundMode={goalFundMode} goalFundSource={goalFundSource} setGoalFundSource={setGoalFundSource}
                    openGoalFunder={openGoalFunder} fundGoal={fundGoal} unfundGoal={unfundGoal} mny={mny}/>
                </>
              )}

              {potSection==="income" && (
                <>
                  <div style={cardStyle}>
                    <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:12 }}><RepeatIcon/><span style={{ fontSize:14,fontWeight:700 }}>Recurring Income</span><span className={mny} style={{ fontSize:16,fontWeight:700,color:"#16a34a",marginLeft:"auto",fontFamily:"'DM Mono',monospace" }}>₹{monthlyIncome.toLocaleString("en-IN")}<span style={{ fontSize:11,color:textMute,fontWeight:400 }}>/mo</span></span></div>
                    {(pot.incomes||[]).map(inc => (
                      <div key={inc.id} style={{ display:"flex",alignItems:"center",gap:8,marginBottom:10,paddingBottom:10,borderBottom:`1px solid ${border}` }}>
                        <div style={{ flex:1 }}><p style={{ margin:0,fontSize:14,fontWeight:600 }}>{inc.label}</p><p style={{ margin:0,fontSize:12,color:textMute }}>₹{inc.amount.toLocaleString("en-IN")} / {inc.frequency}{inc.autoDay ? ` · auto on day ${inc.autoDay}` : ""}</p></div>
                        {(inc.creditedMonths||[]).includes(today.slice(0,7))
                          ? <span style={{ fontSize:11,fontWeight:700,color:"#16a34a",whiteSpace:"nowrap" }}>✓ Credited</span>
                          : <button onClick={() => creditIncome(inc)} style={btnGreen}><ZapIcon/>Credit</button>}
                        <button onClick={() => editIncome(inc)} style={btnDanger} aria-label="Edit"><EditIcon/></button>
                        <button onClick={() => deleteIncome(inc.id)} style={btnDanger} aria-label="Delete"><TrashIcon/></button>
                      </div>
                    ))}
                    {showIncomeForm
                      ? <div style={{ paddingTop:8,borderTop:`1px solid ${border}` }}>
                          <input value={incName} onChange={e => setIncName(e.target.value)} placeholder="Source (e.g. Salary)" style={{ ...inputStyle,marginBottom:8 }}/>
                          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
                            <input type="number" inputMode="decimal" value={incAmt} onChange={e => setIncAmt(e.target.value)} placeholder="Amount ₹" style={inputStyle}/>
                            <select value={incFreq} onChange={e => setIncFreq(e.target.value)} style={inputStyle}>{RECUR_FREQ.map(f => <option key={f}>{f}</option>)}</select>
                          </div>
                          {incFreq === "Monthly" && (
                            <div style={{ marginBottom:8 }}>
                              <input type="number" inputMode="numeric" value={incAutoDay} onChange={e => setIncAutoDay(e.target.value)} min="1" max="28" placeholder="Auto-credit on day (1–28, optional)" style={inputStyle}/>
                              <p style={{ margin:"3px 0 0",fontSize:10,color:textMute }}>Credited to your default bank automatically each month on this day.</p>
                            </div>
                          )}
                          <div style={{ display:"flex",gap:8 }}><button onClick={saveIncome} style={{ ...btnPrimary,flex:1 }}>{incEditId?"Update":"Add"}</button><button onClick={resetIncomeForm} style={btnSecondary}>Cancel</button></div>
                        </div>
                      : <button onClick={() => setShowIncomeForm(true)} style={{ ...btnSecondary,width:"100%",display:"flex",alignItems:"center",justifyContent:"center",gap:6,marginTop:4 }}><PlusIcon/>Add Income Source</button>
                    }
                  </div>
                  <div style={cardStyle}>
                    <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:12 }}><PiggyIcon/><span style={{ fontSize:14,fontWeight:700 }}>Extra Earnings</span><span style={{ fontSize:11,color:textMute,marginLeft:4 }}>one-time</span></div>
                    {(pot.extras||[]).length===0&&!showExtraForm&&<p style={{ margin:"0 0 8px",fontSize:13,color:textMute }}>No extra earnings logged yet.</p>}
                    {(pot.extras||[]).map(ex => (
                      <div key={ex.id} style={{ display:"flex",alignItems:"center",gap:8,marginBottom:8,paddingBottom:8,borderBottom:`1px solid ${border}` }}>
                        <div style={{ flex:1 }}><p style={{ margin:0,fontSize:13,fontWeight:600 }}>{ex.label}</p><p style={{ margin:0,fontSize:11,color:textMute }}>{formatDate(ex.date)}</p></div>
                        <span style={{ fontSize:14,fontWeight:700,color:"#16a34a" }}>+₹{ex.amount.toLocaleString("en-IN")}</span>
                        <button onClick={() => deleteExtra(ex.id)} style={btnDanger} aria-label="Delete"><TrashIcon/></button>
                      </div>
                    ))}
                    {showExtraForm
                      ? <div style={{ paddingTop:8,borderTop:`1px solid ${border}` }}>
                          <input value={extraLabel} onChange={e => setExtraLabel(e.target.value)} placeholder="Label (e.g. Bonus, Freelance)" style={{ ...inputStyle,marginBottom:8 }}/>
                          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
                            <input type="number" inputMode="decimal" value={extraAmt} onChange={e => setExtraAmt(e.target.value)} placeholder="Amount ₹" style={inputStyle}/>
                            <input type="date" value={extraDate} onChange={e => setExtraDate(e.target.value)} style={inputStyle}/>
                          </div>
                          <div style={{ display:"flex",gap:8 }}><button onClick={saveExtra} style={{ ...btnPrimary,flex:1 }}>Add to Pot</button><button onClick={() => setShowExtraForm(false)} style={btnSecondary}>Cancel</button></div>
                        </div>
                      : <button onClick={() => setShowExtraForm(true)} style={{ ...btnSecondary,width:"100%",display:"flex",alignItems:"center",justifyContent:"center",gap:6 }}><PlusIcon/>Log Extra Earning</button>
                    }
                  </div>
                </>
              )}
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              ADD / SCAN / VOICE TAB
          ════════════════════════════════════════════════════════════════ */}
          {!travelMode.active && tab==="scanvoice" && (
            <>
              {renderExpenseForm("full")}

              <div style={{ display:"flex",alignItems:"center",gap:10,marginBottom:12 }}>
                <div style={{ flex:1,height:1,background:border }}/><span style={{ fontSize:11,fontWeight:600,color:textMute,textTransform:"uppercase",letterSpacing:"0.08em" }}>or use</span><div style={{ flex:1,height:1,background:border }}/>
              </div>

              {repeatables.length > 0 && !editingId && (
                <div style={{ ...cardStyle,padding:"14px 16px" }}>
                  <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:10 }}>
                    <Glyph d={ICON_PATHS.repeat} color={textMute} size={16}/>
                    <p style={{ margin:0,fontSize:13,fontWeight:600,color:textMain,flex:1 }}>Repeat a recent one</p>
                    <span style={{ fontSize:11,color:textMute }}>fills the form</span>
                  </div>
                  <div style={{ display:"flex",flexDirection:"column" }}>
                    {repeatables.map((e, k) => (
                      <button key={e.id} onClick={() => { haptic(6); setAmount(String(e.amount)); setSelCat(e.category); setNote(e.note || ""); if (e.paySource) setPaySource(e.paySource); setDate(today); window.scrollTo({ top:0, behavior:"smooth" }); showToast("Filled in — check and tap Add"); }}
                        style={{ display:"flex",alignItems:"center",gap:12,padding:"9px 0",background:"none",border:"none",borderTop:k ? `1px solid ${border}` : "none",cursor:"pointer",textAlign:"left",color:textMain,fontFamily:"inherit" }}>
                        <CatTile name={e.category} size={34}/>
                        <span style={{ flex:1,minWidth:0 }}>
                          <span style={{ display:"block",fontSize:14,fontWeight:500,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{e.note || e.category}</span>
                          <span style={{ display:"block",fontSize:11,color:textMute }}>{e.category} · {sourceName(e.paySource || "bank") || "Bank"}</span>
                        </span>
                        <span style={{ fontSize:14,fontWeight:600 }}>₹{e.amount.toLocaleString("en-IN")}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button onClick={() => { haptic(6); setShowCatManager(true); }}
                style={{ ...cardStyle,width:"100%",display:"flex",alignItems:"center",gap:12,cursor:"pointer",textAlign:"left",color:textMain,fontFamily:"inherit" }}>
                <span style={{ width:38,height:38,borderRadius:isRetro?0:12,background:subbg,display:"flex",alignItems:"center",justifyContent:"center",color:textMain }}><Glyph d={ICON_PATHS.grid} size={17}/></span>
                <span style={{ flex:1 }}><span style={{ display:"block",fontSize:14,fontWeight:600 }}>Categories</span><span style={{ display:"block",fontSize:11,color:textMute }}>{categories.length} · limits, icons, colours</span></span>
                <Glyph d={ICON_PATHS.chev} color={textMute} size={16}/>
              </button>

              {/* ── Empty days this week: say what happened ── */}
              {(() => {
                const empty = getLastNDays(7).filter(d => d !== today && (streakInfo.status[d] === "missed" || streakInfo.status[d] === "shielded")).reverse();
                if (!empty.length) return null;
                return (
                  <div style={{ ...cardStyle,padding:"14px 16px" }}>
                    <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:8 }}>
                      <Glyph d={ICON_PATHS.cal} color={textMute} size={16}/>
                      <p style={{ margin:0,fontSize:13,fontWeight:600,color:textMain,flex:1 }}>Days with nothing logged</p>
                    </div>
                    {empty.slice(0, 5).map((d, k) => (
                      <div key={d} style={{ display:"flex",alignItems:"center",gap:8,padding:"9px 0",borderTop:k ? `1px solid ${border}` : "none" }}>
                        <span style={{ flex:1,fontSize:13,color:textMain }}>{formatDate(d)}{streakInfo.status[d] === "shielded" && <span style={{ marginLeft:6,fontSize:11,color:textMute }}>· shield used</span>}</span>
                        <button onClick={() => { haptic(6); addSpendsFor(d); }} style={{ ...btnSecondary,padding:"6px 10px",fontSize:12 }}>Add spends</button>
                        <button onClick={() => { haptic([10,30,10]); markNoSpend(d); }} style={{ ...btnSecondary,padding:"6px 10px",fontSize:12 }}>Nothing spent</button>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              BILLS & LOANS TAB
          ════════════════════════════════════════════════════════════════ */}
          {!travelMode.active && tab==="bills" && (
            <>
              {/* Sub-tab switcher */}
              <div style={{ display:"flex",background:subbg,borderRadius:14,padding:4,marginBottom:16,border:cardBorder }}>
                {[["recurring","Bills"],["loans","Loans"],["cards","Cards"]].map(([id,label]) => (
                  <button key={id} onClick={() => setBillsSubTab(id)}
                    style={{ flex:1,padding:"8px 6px",borderRadius:10,border:"none",cursor:"pointer",fontSize:12,fontWeight:700,
                      background:billsSubTab===id ? (dark?(isRetro?RETRO_THEME_DARK.subbg:tn("#1e293b")):"#fff") : "transparent",
                      color:billsSubTab===id ? (id==="recurring"?accent:id==="cards"?"#7c3aed":"#0ea5e9") : textMute,
                      boxShadow:billsSubTab===id?"0 1px 6px rgba(0,0,0,0.10)":"none",
                      transition:"all 0.15s",whiteSpace:"nowrap" }}>
                    {label}
                  </button>
                ))}
              </div>

              {/* ── BILLS & RECURRING sub-tab ── */}
              {billsSubTab==="recurring" && tab==="bills" && (
                <>
                  {recurring.length>0 && !showRForm && (
                    <div style={{ background:dark?"linear-gradient(135deg,#172554,#1e1b4b)":"linear-gradient(135deg,#eff6ff,#eef2ff)",border:dark?"1px solid #1e3a8a":"1px solid #bfdbfe",borderRadius:16,padding:"14px 16px",marginBottom:12,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                      <div>
                        <p style={{ margin:0,fontSize:11,fontWeight:600,textTransform:"uppercase",letterSpacing:"0.08em",color:dark?"#93c5fd":"#2563eb" }}>Monthly commitment</p>
                        <p style={{ margin:"3px 0 0",fontSize:24,fontWeight:800,fontFamily:"'DM Mono',monospace",color:dark?"#93c5fd":"#1d4ed8",letterSpacing:"-1px" }}>₹{recurringMonthly.toLocaleString("en-IN")}</p>
                      </div>
                      <div style={{ textAlign:"right" }}>
                        <p style={{ margin:0,fontSize:11,color:dark?"#93c5fd":"#3b82f6" }}>{recurring.length} active</p>
                        {reminders.length>0 && <p style={{ margin:"3px 0 0",fontSize:11,fontWeight:700,color:"#f97316" }}>{reminders.length} due soon</p>}
                      </div>
                    </div>
                  )}
                  {!showRForm && recurringSuggestions.length > 0 && (
                    <div style={{ ...cardStyle, border:tintBorder(dark?"#854d0e":"#fde68a"), background:dark?"rgba(234,179,8,0.06)":"#fffbeb" }}>
                      <p style={{ margin:"0 0 2px",fontSize:13,fontWeight:700,color:textMain }}>Looks recurring</p>
                      <p style={{ margin:"0 0 8px",fontSize:11,color:textMute }}>Same spend in 3+ different months at about the same amount.</p>
                      {recurringSuggestions.map((s, i) => (
                        <div key={s.key} style={{ display:"flex",alignItems:"center",gap:8,padding:"8px 0",borderTop:i===0?"none":`1px solid ${border}` }}>
                          <div style={{ flex:1,minWidth:0 }}>
                            <p style={{ margin:0,fontSize:13,fontWeight:600,color:textMain,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{s.name}</p>
                            <p style={{ margin:0,fontSize:11,color:textMute }}>~₹{s.amount.toLocaleString("en-IN")}/month · {s.category} · {s.months} months</p>
                          </div>
                          <button onClick={() => adoptSuggestion(s)} style={{ ...btnPrimary,padding:"6px 12px",fontSize:12 }}>Add</button>
                          <button onClick={() => dismissSuggestion(s)} title="Not a bill" aria-label="Not a bill" style={btnDanger}><XIcon/></button>
                        </div>
                      ))}
                    </div>
                  )}
                  {showRForm
                    ? <div style={cardStyle}>
                        <h2 style={{ margin:"0 0 12px",fontSize:14,fontWeight:600 }}>{rEditId?"Edit":"New Bill / Recurring Payment"}</h2>
                        <input value={rName} onChange={e => setRName(e.target.value)} placeholder="Name (e.g. Rent, Netflix, EMI)" style={{ ...inputStyle,marginBottom:8 }}/>
                        <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
                          <input type="number" inputMode="decimal" value={rAmount} onChange={e => setRAmount(e.target.value)} placeholder="Amount ₹" style={inputStyle}/>
                          <select value={rCat} onChange={e => setRCat(e.target.value)} style={inputStyle}>{categories.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
                        </div>
                        <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8 }}>
                          <select value={rFreq} onChange={e => setRFreq(e.target.value)} style={inputStyle}>{RECUR_FREQ.map(f => <option key={f}>{f}</option>)}</select>
                          <div>
                            <p style={{ margin:"0 0 4px",fontSize:11,color:textMute,fontWeight:500 }}>Due date</p>
                            <input type="date" value={rDueDate} onChange={e => setRDueDate(e.target.value)} style={inputStyle}/>
                          </div>
                        </div>
                        <p style={{ margin:"0 0 10px",fontSize:11,color:textMute }}>Reminder appears 3 days before each due date. Dates on the 29th–31st move to the last day of shorter months.</p>
                        <div style={{ display:"flex",gap:8 }}><button onClick={saveRecurring} style={{ ...btnPrimary,flex:1 }}>{rEditId?"Update":"Add"}</button><button onClick={resetRForm} style={btnSecondary}>Cancel</button></div>
                      </div>
                    : <button onClick={() => setShowRForm(true)} style={{ ...btnPrimary,width:"100%",marginBottom:12,display:"flex",alignItems:"center",justifyContent:"center",gap:6 }}><PlusIcon/>Add Bill / Recurring</button>
                  }
                  {recurring.length===0
                    ? <div style={{ ...cardStyle,textAlign:"center",padding:40 }}>
                        <div style={{ marginBottom:8 }}><IconTile d={ICON_PATHS.list} size={48}/></div>
                        <p style={{ color:textMute,margin:0,fontWeight:600 }}>No bills yet</p>
                        <p style={{ color:textMute,fontSize:12,margin:"4px 0 0" }}>Add rent, subscriptions, utility bills here.</p>
                      </div>
                    : <div style={{ background:cardBg,border:cardBorder,borderRadius:R.card,overflow:"hidden",boxShadow:cardShadow }}>
                        {recurring.map((r,i) => {
                          const days = daysFromToday(r.nextDue);
                          // "Paid" = the last cycle is settled and the next one isn't due yet.
                          const paidTM = recurPaidThisCycle(r) && days > 3;
                          const isOverdue=days<0, isDueToday=days===0, dueSoon=days>=1&&days<=3;
                          return (
                            <div key={r.id} style={{ padding:"14px 16px",borderBottom:i<recurring.length-1?`1px solid ${border}`:"none" }}>
                              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start" }}>
                                <div style={{ flex:1 }}>
                                  <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:4,flexWrap:"wrap" }}>
                                    <span style={{ fontSize:15,fontWeight:700 }}>{r.name}</span>
                                    <span style={{ ...getCatStyle(r.category),padding:"2px 8px",borderRadius:99,fontSize:11,fontWeight:600 }}>{r.category}</span>
                                    {isOverdue&&!paidTM&&!r.paused&&<span style={{ background:"#fef2f2",color:"#dc2626",borderRadius:99,padding:"2px 8px",fontSize:11,fontWeight:700,border:"1px solid #fca5a5" }}>{Math.abs(days)}d overdue</span>}
                                    {isDueToday&&!paidTM&&!r.paused&&<span style={{ background:"#fff7ed",color:"#ea580c",borderRadius:99,padding:"2px 8px",fontSize:11,fontWeight:700 }}>Due today</span>}
                                    {dueSoon&&!r.paused&&<span style={{ background:"#fffbeb",color:"#ca8a04",borderRadius:99,padding:"2px 8px",fontSize:11,fontWeight:600 }}>{days===1 ? "Due tomorrow" : `Due in ${days}d`}</span>}
                                    {paidTM&&<span style={{ background:dark?"#052e16":"#d1fae5",color:dark?"#34d399":"#065f46",borderRadius:99,padding:"2px 8px",fontSize:11,fontWeight:600,display:"flex",alignItems:"center",gap:3 }}><CheckIcon/>Paid</span>}
                                    {r.paused&&<span style={{ background:dark?tn("#374151"):"#f3f4f6",color:textMute,borderRadius:99,padding:"2px 8px",fontSize:11,fontWeight:600 }}>⏸ Paused</span>}
                                  </div>
                                  <div style={{ display:"flex",gap:16,fontSize:12,color:textMute }}><span>₹{r.amount.toLocaleString("en-IN")} / {r.frequency}</span><span>Next: {formatDate(r.nextDue)}</span></div>
                                </div>
                                <div style={{ display:"flex",gap:6,alignItems:"center",marginLeft:8,flexWrap:"wrap",justifyContent:"flex-end" }}>
                                  {!paidTM && !r.paused && (
                                    <div style={{ display:"flex",gap:3,background:subbg,borderRadius:10,padding:3,border:cardBorder }}>
                                      <button onClick={() => { haptic([10,30,10]); markPaid(r,"bank"); }} style={{ display:"flex",alignItems:"center",gap:3,padding:"5px 10px",borderRadius:7,border:"none",cursor:"pointer",fontSize:11,fontWeight:600,background:"#2563eb",color:"#fff" }}><BankIcon/>Bank</button>
                                      <button onClick={() => { haptic([10,30,10]); markPaid(r,"cash"); }} style={{ display:"flex",alignItems:"center",gap:3,padding:"5px 10px",borderRadius:7,border:"none",cursor:"pointer",fontSize:11,fontWeight:600,background:"#16a34a",color:"#fff" }}><CashIcon/>Cash</button>
                                    </div>
                                  )}
                                  {paidTM && !r.paused && <button onClick={() => markPaid(r,"bank")} style={{ ...btnSecondary,padding:"5px 10px",fontSize:11 }}>Pay early</button>}
                                  {!paidTM && !r.paused && days <= 3 && <button onClick={() => skipRecurring(r)} title="Skip this payment" aria-label="Skip this payment" style={{ ...btnSecondary,padding:"5px 10px",fontSize:11 }}>Skip</button>}
                                  <button onClick={() => togglePauseRecurring(r)} title={r.paused ? "Resume" : "Pause"} aria-label={r.paused ? "Resume bill" : "Pause bill"} style={btnDanger}>{r.paused ? "▶" : "⏸"}</button>
                                  <button onClick={() => editRecurring(r)} style={btnDanger} aria-label="Edit"><EditIcon/></button>
                                  <button onClick={() => deleteRecurring(r.id)} style={btnDanger} aria-label="Delete"><TrashIcon/></button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                  }
                </>
              )}

              {/* ── LOANS & EMIs sub-tab ── */}
              {billsSubTab==="loans" && tab==="bills" && (
                <EmiTab dark={dark} cardBg={cardBg} border={border} textMute={textMute} textMain={textMain} subbg={subbg} inputBg={inputBg} inputBorder={inputBorder}
                  showToast={showToast} today={today} accent={accent}
                  emis={emis} setEmis={setEmis} mny={mny} isRetro={isRetro} onPayEmi={payEmiLoan} onMarkPaid={markEmiPaidOnly}/>
              )}

              {/* ── CREDIT CARDS sub-tab ── */}
              {billsSubTab==="cards" && tab==="bills" && (
                <CreditCardTab cards={cards} setCards={setCards} expenses={expenses} banks={banks} usableCash={Number(pot.usableCash)||0}
                  payCardBill={payCardBill} showToast={showToast} today={today} dark={dark} cardBg={cardBg} border={border}
                  textMute={textMute} textMain={textMain} subbg={subbg} inputBg={inputBg} inputBorder={inputBorder}
                  accent={accent} isRetro={isRetro} mny={mny} focusCardId={focusCardId} clearFocus={() => setFocusCardId(null)}/>
              )}
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              SPLIT WITH FRIENDS TAB — kept separate from Expenses
          ════════════════════════════════════════════════════════════════ */}
          {!travelMode.active && tab==="split" && (
            <>
              <div style={cardStyle}>
                <h2 style={{ margin:"0 0 12px",fontSize:14,fontWeight:600 }}>Friends</h2>
                <div style={{ display:"flex",gap:6,marginBottom:friends.length?12:0 }}>
                  <input ref={newFriendInputRef} defaultValue="" placeholder="Friend's name" onKeyDown={e => e.key==="Enter"&&addFriend()} style={{ ...inputStyle,flex:1 }}/>
                  <button onClick={addFriend} style={btnPrimary}>Add</button>
                </div>
                {friends.length>0 && (
                  <div style={{ display:"flex",flexWrap:"wrap",gap:6 }}>
                    {friends.map(f => {
                      const confirming = friendDeleteConfirm===f.id;
                      return (
                        <div key={f.id} style={{ display:"flex",alignItems:"center",gap:6,background:subbg,border:cardBorder,borderRadius:99,padding:"6px 10px" }}>
                          <span style={{ fontSize:12,fontWeight:600,color:textMain }}>{f.name}</span>
                          <button onClick={() => editFriendUpi(f)} title={f.upi ? `UPI: ${f.upi}` : "Add UPI ID"} style={{ background:"none",border:"none",cursor:"pointer",fontSize:10,fontWeight:700,color:f.upi?"#16a34a":textMute,padding:"2px 4px" }}>{f.upi ? "UPI ✓" : "+UPI"}</button>
                          {confirming
                            ? <button onClick={() => deleteFriend(f.id)} style={{ background:"#ef4444",color:"#fff",border:"none",borderRadius:8,padding:"2px 6px",fontSize:10,fontWeight:700,cursor:"pointer" }}>Confirm?</button>
                            : <button onClick={() => setFriendDeleteConfirm(f.id)} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,display:"flex",alignItems:"center",justifyContent:"center",padding:0,width:32,height:32,minWidth:32,minHeight:32,flexShrink:0 }}><XIcon/></button>
                          }
                        </div>
                      );
                    })}
                  </div>
                )}
                {friends.length===0 && <p style={{ margin:0,fontSize:12,color:textMute }}>Add friends here to start splitting bills with them. This never affects your expense totals.</p>}
              </div>

              <div style={cardStyle}>
                <h2 style={{ margin:"0 0 4px",fontSize:14,fontWeight:600 }}>New Split</h2>
                <p style={{ margin:"0 0 12px",fontSize:11,color:textMute }}>A topic can hold many expenses — e.g. a whole day out — added one at a time below. Kept separate from your Expenses — nothing here touches your budget unless you log it yourself.</p>
                <div style={{ marginBottom:12 }}>
                  <label style={{ display:"block",fontSize:11,fontWeight:600,color:textMute,marginBottom:4 }}>Topic (optional)</label>
                  <input value={splitTitle} onChange={e => setSplitTitle(e.target.value)} placeholder="e.g. Goa trip, Saturday out" style={inputStyle}/>
                </div>

                {friends.length===0
                  ? <p style={{ margin:0,fontSize:12,color:textMute }}>Add at least one friend above to create a split.</p>
                  : (
                    <>
                      {/* Draft expenses already added to this topic */}
                      {splitItems.length>0 && (
                        <div style={{ display:"flex",flexDirection:"column",gap:6,marginBottom:12 }}>
                          {splitItems.map(it => (
                            <div key={it.id} style={{ display:"flex",alignItems:"center",gap:8,padding:"8px 10px",background:subbg,borderRadius:10,border:cardBorder }}>
                              <div style={{ flex:1,minWidth:0 }}>
                                <p style={{ margin:0,fontSize:13,fontWeight:700,color:textMain }}>{it.note || "Expense"} · ₹{it.amount.toLocaleString("en-IN")}</p>
                                <p style={{ margin:0,fontSize:11,color:textMute,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis" }}>
                                  Paid by {splitPersonName(it.paidBy)} · split between {it.participantIds.map(splitPersonName).join(", ")}
                                </p>
                              </div>
                              <button onClick={() => editSplitItem(it.id)} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,fontSize:11,fontWeight:700,padding:"4px 6px",flexShrink:0 }}>Edit</button>
                              <button onClick={() => removeSplitItem(it.id)} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,display:"flex",alignItems:"center",padding:0,flexShrink:0 }}><XIcon/></button>
                            </div>
                          ))}
                          <p style={{ margin:0,fontSize:11,color:textMute,textAlign:"right" }}>₹{splitItems.reduce((s,it)=>s+it.amount,0).toLocaleString("en-IN")} across {splitItems.length} expense{splitItems.length!==1?"s":""} so far</p>
                        </div>
                      )}

                      {/* Draft expense entry form */}
                      <div style={{ padding:"10px",background:subbg,borderRadius:10,border:cardBorder,marginBottom:12 }}>
                        <p style={{ margin:"0 0 8px",fontSize:11,fontWeight:700,color:textMute,textTransform:"uppercase",letterSpacing:"0.04em" }}>{splitEditingItemId ? "Edit expense" : "Add an expense"}</p>
                        <div style={{ display:"flex",gap:8,marginBottom:8 }}>
                          <input type="number" inputMode="decimal" value={itemAmount} onChange={e => setItemAmount(e.target.value)} placeholder="₹ amount" style={{ ...inputStyle,width:110 }}/>
                          <input value={itemNote} onChange={e => setItemNote(e.target.value)} placeholder="What for? (e.g. Lunch)" style={{ ...inputStyle,flex:1 }}/>
                        </div>
                        <div style={{ marginBottom:8 }}>
                          <label style={{ display:"block",fontSize:11,fontWeight:600,color:textMute,marginBottom:4 }}>Paid by</label>
                          <select value={itemPaidBy} onChange={e => setItemPaidBy(e.target.value)} style={inputStyle}>
                            <option value="me">{userName||"Me"}</option>
                            {friends.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                          </select>
                        </div>
                        <div>
                          <label style={{ display:"block",fontSize:11,fontWeight:600,color:textMute,marginBottom:4 }}>Split between (includes the payer only if they're ticked too)</label>
                          <div style={{ display:"flex",flexDirection:"column",gap:6 }}>
                            {[{ id:"me", name:userName||"Me" }, ...friends].map(p => {
                              const checked = itemParticipantIds.includes(p.id);
                              return (
                                <div key={p.id} style={{ display:"flex",alignItems:"center",gap:8 }}>
                                  <button onClick={() => toggleItemParticipant(p.id)} style={{ width:20,height:20,borderRadius:6,border:`1.5px solid ${checked?accent:border}`,background:checked?accent:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,color:onAccent(accent) }}>
                                    {checked && <CheckIcon/>}
                                  </button>
                                  <span style={{ fontSize:13,color:textMain }}>{p.name}{p.id===itemPaidBy?" (paid)":""}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        <div style={{ display:"flex",gap:8,marginTop:10 }}>
                          {splitEditingItemId && <button onClick={resetItemDraft} style={{ ...btnSecondary,flex:1 }}>Cancel</button>}
                          <button onClick={addOrUpdateSplitItem} style={{ ...btnPrimary,flex:1 }}>{splitEditingItemId ? "Update expense" : "Add expense"}</button>
                        </div>
                      </div>
                    </>
                  )
                }

                <div style={{ display:"flex",gap:8 }}>
                  <button onClick={previewSplit} style={{ ...btnSecondary,flex:1 }}>Preview</button>
                  <button onClick={saveSplit} style={{ ...btnPrimary,flex:1 }}>Save Split</button>
                </div>
              </div>

              {splitResult && (
                <div style={cardStyle}>
                  <h2 style={{ margin:"0 0 10px",fontSize:14,fontWeight:600 }}>Settlement</h2>
                  <p style={{ margin:"0 0 10px",fontSize:12,color:textMute }}>
                    Total ₹{splitResult.total.toLocaleString("en-IN")} across {splitItems.length} expense{splitItems.length!==1?"s":""}, {splitResult.balances.length} people involved
                  </p>
                  {splitResult.transactions.length===0
                    ? <p style={{ margin:0,fontSize:13,color:textMain }}>Everyone's already even — nobody owes anything </p>
                    : (
                      <div style={{ display:"flex",flexDirection:"column",gap:6 }}>
                        {splitResult.transactions.map((t,i) => (
                          <div key={i} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 10px",background:subbg,borderRadius:10,border:cardBorder,fontSize:13 }}>
                            <strong style={{ color:textMain }}>{t.from}</strong>
                            <span style={{ color:textMute }}>owes</span>
                            <strong style={{ color:textMain }}>{t.to}</strong>
                            <span style={{ marginLeft:"auto",fontWeight:700,color:accent }}>₹{t.amount.toLocaleString("en-IN")}</span>
                          </div>
                        ))}
                      </div>
                    )
                  }
                  <button onClick={resetSplitForm} style={{ ...btnSecondary,marginTop:10,width:"100%" }}>New split</button>
                </div>
              )}

              {splits.length>0 && (
                <div style={cardStyle}>
                  <h2 style={{ margin:"0 0 12px",fontSize:14,fontWeight:600 }}>Past Splits</h2>
                  <div style={{ display:"flex",flexDirection:"column",gap:8 }}>
                    {splits.map(s => {
                      const confirming = splitDeleteConfirm===s.id;
                      // Legacy records (saved before itemized splits) have `entries`
                      // instead of `items` — fall back to their flat name list.
                      const peopleNames = s.items ? [...new Set(s.items.flatMap(it => it.participantNames||it.participantIds||[]))] : (s.entries||[]).map(e=>e.name);
                      return (
                        <div key={s.id} style={{ padding:"10px 12px",background:subbg,borderRadius:12,border:cardBorder }}>
                          <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:6 }}>
                            <span style={{ flex:1,fontSize:13,fontWeight:700,color:textMain }}>{s.title}</span>
                            {s.transactions.length>0 && s.transactions.every(t=>t.paid) && (
                              <span style={{ fontSize:10,fontWeight:700,padding:"1px 6px",borderRadius:99,background:dark?"rgba(22,163,74,0.15)":"#dcfce7",color:"#16a34a" }}>✓ Settled</span>
                            )}
                            <span style={{ fontSize:11,color:textMute }}>{formatDate(s.date)}</span>
                            {confirming
                              ? <button onClick={() => deleteSplit(s.id)} style={{ background:"#ef4444",color:"#fff",border:"none",borderRadius:8,padding:"3px 8px",fontSize:10,fontWeight:700,cursor:"pointer" }}>Confirm?</button>
                              : <button onClick={() => setSplitDeleteConfirm(s.id)} style={{ background:"none",border:"none",cursor:"pointer",color:textMute,display:"flex",alignItems:"center",padding:0 }}><TrashIcon/></button>
                            }
                          </div>
                          <p style={{ margin:"0 0 6px",fontSize:11,color:textMute }}>
                            ₹{s.total.toLocaleString("en-IN")}{s.items ? ` across ${s.items.length} expense${s.items.length!==1?"s":""}` : ""} between {peopleNames.join(", ")}
                          </p>
                          {s.items && mySplitShare(s) > 0 && (s.shareLogged
                            ? <p style={{ margin:"0 0 6px",fontSize:11,color:"#16a34a",fontWeight:600 }}>✓ Your share (₹{mySplitShare(s).toLocaleString("en-IN")}) is logged as an expense</p>
                            : <button onClick={() => logSplitShare(s)} style={{ ...btnSecondary,padding:"5px 10px",fontSize:12,marginBottom:6 }}>Log my share ₹{mySplitShare(s).toLocaleString("en-IN")} as an expense</button>
                          )}
                          {s.items && (
                            <div style={{ display:"flex",flexDirection:"column",gap:2,marginBottom:6 }}>
                              {s.items.map(it => (
                                <p key={it.id} style={{ margin:0,fontSize:11,color:textMute }}>
                                  {it.note || "Expense"} · ₹{it.amount.toLocaleString("en-IN")} — {it.paidByName||splitPersonName(it.paidBy)} paid, split with {(it.participantNames||it.participantIds.map(splitPersonName)).join(", ")}
                                </p>
                              ))}
                            </div>
                          )}
                          {s.transactions.length===0
                            ? <p style={{ margin:0,fontSize:12,color:textMain }}>Settled — nobody owed anything.</p>
                            : s.transactions.map((t,i) => (
                              <div key={i} style={{ display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:"3px 0" }}>
                                <p style={{ margin:0,fontSize:12,color:t.paid?textMute:textMain,textDecoration:t.paid?"line-through":"none" }}>{t.from} → {t.to}: <strong>₹{t.amount.toLocaleString("en-IN")}</strong></p>
                                <div style={{ display:"flex",gap:6,alignItems:"center",flexShrink:0 }}>
                                {!t.paid && upiActionFor(t, s)}
                                <button onClick={() => { haptic(8); toggleTransactionPaid(s.id, i); }}
                                  style={{ fontSize:10,fontWeight:700,padding:"3px 8px",borderRadius:99,border:t.paid?"1px solid #16a34a":cardBorder,background:t.paid?(dark?"rgba(22,163,74,0.15)":"#dcfce7"):"none",color:t.paid?"#16a34a":textMute,cursor:"pointer",whiteSpace:"nowrap",flexShrink:0 }}>
                                  {t.paid ? "✓ Paid" : "Mark paid"}
                                </button>
                                </div>
                              </div>
                            ))
                          }
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

        </div>{/* /maxWidth */}

        {/* ════════════════════════════════════════════════════════════════
            NOTIFICATION PANEL
        ════════════════════════════════════════════════════════════════ */}
        {showNotifPanel && (() => {
          const tone = { logtoday:"#F5A35C", logyday:"#F5A35C", card:"#A78BFA", emi:"#60A5FA", bill:"#5EB8D9", salary:"#34D399", limit:"#F59E0B", pace:"#F59E0B", backup:textMute };
          const iconFor = a => a.type === "card" ? ICON_PATHS.card : a.type === "emi" ? ICON_PATHS.bank : a.type === "bill" ? CAT_GLYPHS.bills
            : a.type === "logtoday" || a.type === "logyday" ? ICON_PATHS.flame : a.type === "salary" ? ICON_PATHS.wallet : a.type === "limit" ? catGlyph(categories.find(c => c.name === a.cat) || a.cat) : a.type === "pace" ? ICON_PATHS.trend : ICON_PATHS.download;
          const small = { height:34,padding:"0 12px",borderRadius:isRetro?0:10,fontSize:12,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap",fontFamily:"inherit" };
          const primary = { ...small, background:navAccent, color:onAccent(navAccent), border:isRetro?`2px solid ${retroLine}`:"none" };
          const ghost = { ...small, background:"none", color:textMute, border:`1px solid ${border}`, fontWeight:500 };
          const done = key => { haptic(5); setDismissedMap(p => ({ ...p, [key]: today })); };
          const actionsFor = a => {
            if (a.type === "card") return <><button style={primary} onClick={() => { haptic(8); payFromReminder(a.item, "bank"); setShowNotifPanel(false); }}>Pay bill</button><button style={ghost} onClick={() => done(a.item.id)}>Remind me tomorrow</button></>;
            if (a.type === "emi") return <><button style={primary} onClick={() => { haptic([10,30,10]); payFromReminder(a.item, "bank"); }}>Pay EMI</button><button style={ghost} onClick={() => done(a.item.id)}>Remind me tomorrow</button></>;
            if (a.type === "bill") { const r = recurring.find(x => x.id === a.item.id); return <><button style={primary} onClick={() => { haptic([10,30,10]); payFromReminder(a.item, "bank"); }}>Mark paid</button>{r && <button style={ghost} onClick={() => skipRecurring(r)}>Skip this time</button>}<button style={ghost} onClick={() => done(a.item.id)}>Tomorrow</button></>; }
            if (a.type === "logtoday") return <><button style={primary} onClick={() => { setShowNotifPanel(false); addSpendsFor(today); }}>Add spends</button><button style={ghost} onClick={() => markNoSpend(today)}>No-spend day</button></>;
            if (a.type === "logyday") return <><button style={primary} onClick={() => { setShowNotifPanel(false); addSpendsFor(yesterdayStr); }}>Add spends</button><button style={ghost} onClick={() => markNoSpend(yesterdayStr)}>Nothing spent</button></>;
            if (a.type === "salary") return <><button style={primary} onClick={() => { haptic([10,30,10]); creditIncome(a.inc); }}>Mark received</button><button style={ghost} onClick={() => done(a.key)}>Not yet</button></>;
            if (a.type === "limit") return <><button style={ghost} onClick={() => { setShowNotifPanel(false); setDrillCat(a.cat); setTab("expenses"); }}>See spends</button><button style={ghost} onClick={() => done(a.key)}>Hide for today</button></>;
            if (a.type === "pace") return <button style={ghost} onClick={() => done(a.key)}>Hide for today</button>;
            return <><button style={primary} onClick={() => { exportData(); }}>Back up now</button><button style={ghost} onClick={() => done(a.key)}>Later</button></>;
          };
          const Row = ({ a, first }) => (
            <div style={{ display:"flex",gap:12,padding:"13px 0",borderTop:first ? "none" : `1px solid ${border}` }}>
              <span style={{ width:38,height:38,borderRadius:isRetro?0:12,background:`${tone[a.type]}22`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}><Glyph d={iconFor(a)} color={tone[a.type]} size={18}/></span>
              <div style={{ flex:1,minWidth:0 }}>
                <p style={{ margin:0,fontSize:13,fontWeight:600,lineHeight:1.35,color:a.urgent ? (dark ? "#FCA5A5" : "#B91C1C") : textMain }}>{a.title}</p>
                <p className={a.type === "card" ? mny : undefined} style={{ margin:"3px 0 0",fontSize:11,color:textMute,lineHeight:1.45 }}>{a.sub}</p>
                <div style={{ display:"flex",gap:8,marginTop:9,flexWrap:"wrap" }}>{actionsFor(a)}</div>
              </div>
            </div>
          );
          const Toggle = ({ k, title, sub, first }) => (
            <div style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 0",borderTop:first ? "none" : `1px solid ${border}` }}>
              <div style={{ flex:1 }}><p style={{ margin:0,fontSize:13,fontWeight:500,color:textMain }}>{title}</p><p style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>{sub}</p></div>
              <button role="switch" aria-checked={!!alertPrefs[k]} aria-label={title} onClick={() => { haptic(6); setAlertPrefs(p => ({ ...p, [k]: !p[k] })); }}
                style={{ width:46,height:28,borderRadius:14,border:"none",cursor:"pointer",position:"relative",background:alertPrefs[k] ? navAccent : subbg,flexShrink:0 }}>
                <span style={{ position:"absolute",top:3,left:alertPrefs[k] ? 21 : 3,width:22,height:22,borderRadius:"50%",background:alertPrefs[k] ? onAccent(navAccent) : textMute,transition:"left 0.15s" }}/>
              </button>
            </div>
          );
          const group = { background:subbg,border:`1px solid ${border}`,borderRadius:isRetro?0:16,padding:"2px 14px",marginBottom:12 };
          const lab = { margin:"12px 0 0",fontSize:11,fontWeight:600,letterSpacing:"0.14em",textTransform:"uppercase",color:textMute };
          return (
          <>
            <div onClick={() => setShowNotifPanel(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.5)",zIndex:200,backdropFilter:"blur(2px)" }}/>
            <div role="dialog" aria-label="Notifications" style={{ position:"fixed",bottom:0,left:0,right:0,zIndex:201,background:cardBg,borderRadius:isRetro?"0":"24px 24px 0 0",maxHeight:"85vh",display:"flex",flexDirection:"column",boxShadow:"0 -8px 32px rgba(0,0,0,0.3)",borderTop:isRetro?`3px solid ${retroLine}`:`1px solid ${border}`,maxWidth:640,margin:"0 auto" }}>
              <div style={{ display:"flex",justifyContent:"center",padding:"10px 0 2px",flexShrink:0 }}><div style={{ width:38,height:4,borderRadius:2,background:border }}/></div>
              <div style={{ padding:"4px 18px 10px",display:"flex",alignItems:"center",gap:8,flexShrink:0 }}>
                {notifView === "settings" && <button onClick={() => setNotifView("list")} aria-label="Back" style={{ width:40,height:40,borderRadius:isRetro?0:12,background:subbg,border:`1px solid ${border}`,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:textMain }}><span style={{ display:"flex",transform:"rotate(180deg)" }}><Glyph d={ICON_PATHS.chev} size={17}/></span></button>}
                <p style={{ margin:0,flex:1,fontSize:18,fontWeight:600,color:textMain }}>{notifView === "settings" ? "Alerts" : "Notifications"}</p>
                {notifView === "list" && <button onClick={() => setNotifView("settings")} aria-label="Alert settings" style={{ width:40,height:40,borderRadius:isRetro?0:12,background:subbg,border:`1px solid ${border}`,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:textMain }}><Glyph d={ICON_PATHS.clock} size={17}/></button>}
                <button onClick={() => setShowNotifPanel(false)} aria-label="Close" style={{ width:40,height:40,borderRadius:isRetro?0:12,background:subbg,border:`1px solid ${border}`,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:textMain }}><XIcon/></button>
              </div>
              <div style={{ overflowY:"auto",flex:1,padding:"0 18px 24px" }}>
                {notifView === "list" && <>
                  {alerts.act.length > 0 && <div style={group}><p style={lab}>Needs action · {alerts.act.length}</p>{alerts.act.map((a, i) => <Row key={a.key} a={a} first={i === 0}/>)}</div>}
                  {alerts.heads.length > 0 && <div style={group}><p style={lab}>Heads-up</p>{alerts.heads.map((a, i) => <Row key={a.key} a={a} first={i === 0}/>)}</div>}
                  {alerts.act.length === 0 && alerts.heads.length === 0 && (
                    <div style={{ textAlign:"center",padding:"36px 0" }}>
                      <span style={{ display:"inline-flex",width:52,height:52,borderRadius:isRetro?0:16,background:subbg,alignItems:"center",justifyContent:"center",color:textMute }}><Glyph d={ICON_PATHS.check} size={22}/></span>
                      <p style={{ margin:"12px 0 0",fontSize:14,fontWeight:600,color:textMain }}>All clear</p>
                      <p style={{ margin:"4px 0 0",fontSize:12,color:textMute }}>Nothing due in the next 3 days and no limits close.</p>
                    </div>
                  )}
                </>}
                {notifView === "settings" && <>
                  <div style={group}>
                    <Toggle k="bills" title="Bills and EMIs" sub="From 3 days before, until paid" first/>
                    <Toggle k="cards" title="Credit card due dates" sub="From 3 days before, until paid"/>
                    <Toggle k="limits" title="Category limits" sub="At 80% and when crossed"/>
                    <Toggle k="pace" title="Spending pace" sub="When you're heading over budget"/>
                    <Toggle k="salary" title="Income reminder" sub="If a monthly income isn't marked by the 3rd"/>
                    <Toggle k="backup" title="Backup reminder" sub="When your last backup is over 14 days old"/>
                    <Toggle k="logging" title="Daily logging reminder" sub="After 7 pm if nothing's logged, and the next day if it's still empty"/>
                  </div>
                  <div style={group}>
                    <div style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 0" }}>
                      <div style={{ flex:1 }}><p style={{ margin:0,fontSize:13,fontWeight:500,color:textMain }}>Phone notifications</p><p style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>Due-date reminders when you open the app. They never show amounts or names.</p></div>
                      <button role="switch" aria-checked={!!notifEnabled} aria-label="Phone notifications" onClick={() => { haptic(6); toggleNotif(); }}
                        style={{ width:46,height:28,borderRadius:14,border:"none",cursor:"pointer",position:"relative",background:notifEnabled ? navAccent : subbg,flexShrink:0 }}>
                        <span style={{ position:"absolute",top:3,left:notifEnabled ? 21 : 3,width:22,height:22,borderRadius:"50%",background:notifEnabled ? onAccent(navAccent) : textMute,transition:"left 0.15s" }}/>
                      </button>
                    </div>
                  </div>
                  <p style={{ margin:"0 4px",fontSize:11,color:textMute,lineHeight:1.5 }}>mySpendr keeps everything on this phone with no server, so it can only check what's due while the app is open. Opening it once a day is enough to catch everything.</p>
                </>}
              </div>
            </div>
          </>
          );
        })()}

        {showStreakSheet && (() => {
          const days = getLastNDays(14);
          const look = { spent:["#F5A35C","#F5A35C"], nospend:[dark ? "rgba(110,231,183,0.18)" : "#D1FAE5", dark ? "#6EE7B7" : "#059669"], shielded:[dark ? "rgba(143,179,255,0.15)" : "#DBEAFE", dark ? "#8FB3FF" : "#2563EB"], missed:["transparent", border], open:["transparent", textMain] };
          const canMarkToday = !streakInfo.todayLogged && hourIST >= NO_SPEND_FROM;
          const todayIsNoSpend = noSpendDays.includes(today) && !expenses.some(e => e.date === today);
          return (
            <>
              <div onClick={() => setShowStreakSheet(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.55)",zIndex:205 }}/>
              <div role="dialog" aria-label="Logging streak" style={{ position:"fixed",left:0,right:0,bottom:0,zIndex:206,background:cardBg,borderRadius:isRetro?0:"26px 26px 0 0",borderTop:isRetro?`3px solid ${retroLine}`:`1px solid ${border}`,padding:"10px 20px 26px",display:"flex",flexDirection:"column",gap:16,maxWidth:640,margin:"0 auto",boxSizing:"border-box" }}>
                <span style={{ alignSelf:"center",width:38,height:4,borderRadius:2,background:border }}/>
                <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between" }}>
                  <p style={{ margin:0,fontSize:18,fontWeight:600,color:textMain }}>Logging streak</p>
                  <button onClick={() => setShowStreakSheet(false)} aria-label="Close" style={{ width:40,height:40,borderRadius:isRetro?0:12,background:subbg,border:"none",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:textMain }}><XIcon/></button>
                </div>
                <div style={{ display:"flex",alignItems:"center",gap:14 }}>
                  <span style={{ width:56,height:56,borderRadius:isRetro?0:18,background:"rgba(245,163,92,0.14)",display:"flex",alignItems:"center",justifyContent:"center",color:"#F5A35C" }}><Glyph d={ICON_PATHS.flame} size={28}/></span>
                  <div><p style={{ margin:0,fontSize:30,fontWeight:600,letterSpacing:"-0.02em",color:textMain }}>{streakInfo.count} day{streakInfo.count === 1 ? "" : "s"}</p>
                    <p style={{ margin:"2px 0 0",fontSize:12,color:textMute }}>Best {bestStreak} · every day logged, marked no-spend or shielded</p></div>
                </div>
                <div style={{ background:subbg,border:`1px solid ${border}`,borderRadius:isRetro?0:16,padding:14 }}>
                  <p style={{ margin:"0 0 10px",fontSize:11,color:textMute }}>Last 14 days</p>
                  <div style={{ display:"flex",justifyContent:"space-between" }}>
                    {days.map(d => { const st = streakInfo.status[d] || "none"; const [bg, bd] = look[st] || ["transparent", `${border}66`]; return (
                      <div key={d} title={`${formatDate(d)}: ${st === "open" ? "today, still open" : st === "none" ? "before your first log" : st}`} style={{ display:"flex",flexDirection:"column",alignItems:"center",gap:4 }}>
                        <span style={{ width:20,height:20,borderRadius:isRetro?0:6,background:bg,border:`1.5px solid ${bd}`,boxSizing:"border-box",display:"flex",alignItems:"center",justifyContent:"center",color:st === "spent" ? "#1A1A1D" : bd }}>
                          {st === "spent" && <Glyph d={ICON_PATHS.check} size={11} width={2.6}/>}{st === "nospend" && <Glyph d={ICON_PATHS.leaf} size={11} width={2.2}/>}{st === "shielded" && <Glyph d={ICON_PATHS.shield} size={11} width={2.2}/>}
                        </span>
                        <span style={{ fontSize:9,color:d === today ? textMain : textMute,fontWeight:d === today ? 700 : 400 }}>{"SMTWTFS"[new Date(d + "T00:00:00").getDay()]}</span>
                      </div>
                    ); })}
                  </div>
                  <div style={{ display:"flex",gap:12,flexWrap:"wrap",marginTop:12,fontSize:11,color:textMute }}>
                    {[["#F5A35C","Spent"],[look.nospend[1],"No-spend"],[look.shielded[1],"Shielded"],[border,"Missed"]].map(([c, l]) => <span key={l} style={{ display:"flex",alignItems:"center",gap:5 }}><span style={{ width:10,height:10,borderRadius:3,background:c }}/>{l}</span>)}
                  </div>
                </div>
                <div style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 14px",borderRadius:isRetro?0:14,background:subbg }}>
                  <span style={{ display:"flex",color:look.shielded[1] }}><Glyph d={ICON_PATHS.shield} size={18}/></span>
                  <div style={{ flex:1 }}>
                    <p style={{ margin:0,fontSize:13,fontWeight:600,color:textMain }}>{streakInfo.shields} of {SHIELD_MAX} shields banked</p>
                    <p style={{ margin:"2px 0 0",fontSize:11,color:textMute,lineHeight:1.45 }}>
                      {streakInfo.toNextShield != null ? `Next one after ${streakInfo.toNextShield} more logged day${streakInfo.toNextShield === 1 ? "" : "s"}. ` : "You're holding the most you can. "}
                      A shield covers a finished day with nothing logged, automatically. Log that day later and you get it back.
                    </p>
                  </div>
                </div>
                {todayIsNoSpend
                  ? <button onClick={() => unmarkNoSpend(today)} style={{ ...btnSecondary,height:48 }}>Today is marked no-spend · Undo</button>
                  : <button disabled={!canMarkToday} onClick={() => { haptic([10,30,10]); markNoSpend(today); }}
                      style={{ height:50,borderRadius:isRetro?0:14,border:isRetro?`2px solid ${retroLine}`:"none",background:canMarkToday ? navAccent : subbg,color:canMarkToday ? onAccent(navAccent) : textMute,fontWeight:600,fontSize:14,cursor:canMarkToday ? "pointer" : "default",fontFamily:"inherit" }}>
                      {streakInfo.todayLogged ? "Today is logged" : canMarkToday ? "Mark today as a no-spend day" : "No-spend for today opens at 7 pm"}
                    </button>}
              </div>
            </>
          );
        })()}

        {showCatManager && (() => {
          const q = catSearch.trim().toLowerCase();
          const withLimit = categories.filter(c => Number(c.limit) > 0);
          const near = withLimit.filter(c => (catSpendThisMonth[c.name] || 0) >= c.limit * 0.8);
          const base = catFilter === "limits" ? withLimit : catFilter === "near" ? near : categories;
          const shown = base.filter(c => !q || c.name.toLowerCase().includes(q));
          const inBudget = shown.filter(c => !c.excludeFromBudget), outBudget = shown.filter(c => c.excludeFromBudget);
          const pill = (id, label) => (
            <button key={id} onClick={() => { haptic(5); setCatFilter(id); }} aria-pressed={catFilter === id}
              style={{ fontSize:12,fontWeight:catFilter === id ? 600 : 500,padding:"7px 12px",borderRadius:99,background:catFilter === id ? navAccent : subbg,color:catFilter === id ? onAccent(navAccent) : textMute,border:`1px solid ${catFilter === id ? navAccent : border}`,cursor:"pointer",fontFamily:"inherit",whiteSpace:"nowrap" }}>{label}</button>
          );
          const row = (c, k) => {
            const s = catSpendThisMonth[c.name] || 0, lim = Number(c.limit) || 0, pct = lim ? Math.min(100, Math.round(s * 100 / lim)) : 0;
            const col = getCatAccent(c.name);
            return (
              <button key={c.name} onClick={() => { haptic(6); setCatDeleteConfirm(null); setEditCat({ orig:c.name, name:c.name, limit: lim ? String(lim) : "", colorIdx:c.colorIdx, icon:c.icon || "", excludeFromBudget:!!c.excludeFromBudget }); }}
                style={{ width:"100%",display:"flex",alignItems:"center",gap:12,padding:"11px 0",background:"none",border:"none",borderTop:k ? `1px solid ${border}` : "none",cursor:"pointer",textAlign:"left",color:textMain,fontFamily:"inherit" }}>
                <CatTile name={c.name} size={38}/>
                <span style={{ flex:1,minWidth:0 }}>
                  <span style={{ display:"block",fontSize:14,fontWeight:500 }}>{c.name}</span>
                  {lim > 0 && <span style={{ display:"block",height:4,borderRadius:2,background:subbg,marginTop:7,overflow:"hidden" }}><span style={{ display:"block",height:"100%",width:`${pct}%`,background:pct >= 90 ? "#EF4444" : col }}/></span>}
                </span>
                <span style={{ fontSize:12,color:textMute,whiteSpace:"nowrap" }}>{lim ? `₹${s.toLocaleString("en-IN")} / ₹${lim.toLocaleString("en-IN")}` : s ? `₹${s.toLocaleString("en-IN")}` : "—"}</span>
                <Glyph d={ICON_PATHS.chev} color={textMute} size={15}/>
              </button>
            );
          };
          const group = { background:subbg,border:`1px solid ${border}`,borderRadius:isRetro?0:18,padding:"2px 14px",marginBottom:12 };
          return (
            <>
              <div onClick={() => setShowCatManager(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.5)",zIndex:205 }}/>
              <div role="dialog" aria-label="Categories" style={{ position:"fixed",bottom:0,left:0,right:0,top:"6vh",zIndex:206,background:cardBg,borderRadius:isRetro?0:"24px 24px 0 0",display:"flex",flexDirection:"column",maxWidth:640,margin:"0 auto",borderTop:isRetro?`3px solid ${retroLine}`:`1px solid ${border}` }}>
                <div style={{ display:"flex",justifyContent:"center",padding:"10px 0 2px" }}><div style={{ width:38,height:4,borderRadius:2,background:border }}/></div>
                <div style={{ display:"flex",alignItems:"center",gap:10,padding:"4px 18px 12px" }}>
                  <p style={{ margin:0,flex:1,fontSize:18,fontWeight:600,color:textMain }}>Categories</p>
                  <button onClick={() => { haptic(6); setCatDeleteConfirm(null); setEditCat({ isNew:true, orig:"", name:"", limit:"", colorIdx: categories.length % CAT_PALETTE.length, icon:"", excludeFromBudget:false }); }}
                    style={{ height:40,padding:"0 14px",borderRadius:isRetro?0:12,background:navAccent,color:onAccent(navAccent),border:isRetro?`2px solid ${retroLine}`:"none",fontWeight:600,fontSize:13,display:"flex",alignItems:"center",gap:6,cursor:"pointer",fontFamily:"inherit" }}>
                    <Glyph d={ICON_PATHS.plus} size={15} width={2.2}/>New
                  </button>
                  <button onClick={() => setShowCatManager(false)} aria-label="Close" style={{ width:40,height:40,borderRadius:isRetro?0:12,background:subbg,border:`1px solid ${border}`,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:textMain }}><XIcon/></button>
                </div>
                <div style={{ padding:"0 18px",display:"flex",flexDirection:"column",gap:10 }}>
                  <label style={{ display:"flex",alignItems:"center",gap:10,height:46,padding:"0 14px",borderRadius:isRetro?0:14,background:subbg,border:`1px solid ${border}` }}>
                    <Glyph d={ICON_PATHS.search} color={textMute} size={16}/>
                    <input value={catSearch} onChange={e => setCatSearch(e.target.value)} placeholder={`Search ${categories.length} categories`} aria-label="Search categories"
                      style={{ flex:1,minWidth:0,background:"none",border:"none",outline:"none",color:textMain,fontSize:16,fontFamily:"inherit" }}/>
                  </label>
                  <div style={{ display:"flex",gap:8,overflowX:"auto" }}>
                    {pill("all", `All ${categories.length}`)}{pill("limits", `With limits ${withLimit.length}`)}{pill("near", `Near limit ${near.length}`)}
                  </div>
                </div>
                <div style={{ overflowY:"auto",flex:1,padding:"12px 18px 28px" }}>
                  {inBudget.length > 0 && <div style={group}>{inBudget.map(row)}</div>}
                  {outBudget.length > 0 && <>
                    <p style={{ margin:"4px 4px 8px",fontSize:11,fontWeight:600,letterSpacing:"0.14em",textTransform:"uppercase",color:textMute }}>Left out of the budget</p>
                    <div style={group}>{outBudget.map(row)}</div>
                  </>}
                  {shown.length === 0 && <p style={{ textAlign:"center",fontSize:13,color:textMute,padding:"24px 0" }}>No categories match.</p>}
                </div>
              </div>
            </>
          );
        })()}

        {editCat && (() => {
          const ec = editCat;
          const set = patch => setEditCat(p => ({ ...p, ...patch }));
          const col = catColorFor(ec.colorIdx);
          const isOthers = ec.orig === "Others";
          const field = { height:46,borderRadius:isRetro?0:12,background:subbg,border:`1px solid ${border}`,color:textMain,padding:"0 12px",fontSize:16,outline:"none",width:"100%",boxSizing:"border-box",fontFamily:"inherit" };
          const lab = { display:"flex",flexDirection:"column",gap:6,fontSize:11,color:textMute,minWidth:0 };
          return (
            <>
              <div onClick={() => setEditCat(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.55)",zIndex:215 }}/>
              <div role="dialog" aria-label={ec.isNew ? "New category" : `Edit ${ec.orig}`} style={{ position:"fixed",left:0,right:0,bottom:0,zIndex:216,background:cardBg,borderRadius:isRetro?0:"26px 26px 0 0",borderTop:isRetro?`3px solid ${retroLine}`:`1px solid ${border}`,padding:"10px 20px 24px",display:"flex",flexDirection:"column",gap:16,maxWidth:640,margin:"0 auto",maxHeight:"92vh",overflowY:"auto",boxSizing:"border-box" }}>
                <span style={{ alignSelf:"center",width:38,height:4,borderRadius:2,background:border }}/>
                <div style={{ display:"flex",alignItems:"center",gap:12 }}>
                  <CatTile name={ec.orig || ec.name} size={52} color={col} icon={ec.icon}/>
                  <div style={{ flex:1,minWidth:0 }}><p style={{ margin:0,fontSize:11,color:textMute }}>{ec.isNew ? "New category" : "Category"}</p><p style={{ margin:"2px 0 0",fontSize:20,fontWeight:600,color:textMain,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{ec.name || "Untitled"}</p></div>
                  <button onClick={() => setEditCat(null)} aria-label="Close" style={{ width:40,height:40,borderRadius:isRetro?0:12,background:subbg,border:"none",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:textMain }}><XIcon/></button>
                </div>
                <div style={{ display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:10 }}>
                  <label style={lab}>Name<input value={ec.name} disabled={isOthers} maxLength={30} onChange={e => set({ name:e.target.value })} style={{ ...field,opacity:isOthers ? 0.6 : 1 }}/></label>
                  <label style={lab}>Monthly limit<input value={ec.limit} inputMode="decimal" placeholder="No limit" onChange={e => set({ limit:e.target.value })} style={field}/></label>
                </div>
                <div>
                  <p style={{ margin:"0 0 8px",fontSize:11,color:textMute }}>Icon</p>
                  <div style={{ display:"grid",gridTemplateColumns:"repeat(6,minmax(0,1fr))",gap:8 }}>
                    {CAT_ICON_CHOICES.map(k => { const on = (ec.icon || "") === k || (!ec.icon && catGlyph({ name: ec.name }) === CAT_GLYPHS[k]); return (
                      <button key={k} onClick={() => set({ icon:k })} aria-label={`Icon: ${k}`} aria-pressed={on}
                        style={{ height:44,borderRadius:isRetro?0:12,background:on ? `${col}26` : subbg,border:`1px solid ${on ? col : border}`,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer" }}>
                        <Glyph d={CAT_GLYPHS[k]} color={on ? col : textMain} size={18}/>
                      </button>
                    ); })}
                  </div>
                </div>
                <div>
                  <p style={{ margin:"0 0 8px",fontSize:11,color:textMute }}>Colour</p>
                  <div style={{ display:"flex",gap:10,flexWrap:"wrap" }}>
                    {CAT_PALETTE.map((_, k) => { const c = catColorFor(k); const on = ec.colorIdx % CAT_PALETTE.length === k; return (
                      <button key={k} onClick={() => set({ colorIdx:k })} aria-label={`Colour ${k + 1}`} aria-pressed={on}
                        style={{ width:32,height:32,borderRadius:"50%",background:c,border:"none",cursor:"pointer",boxShadow:on ? `0 0 0 2px ${cardBg}, 0 0 0 4px ${c}` : "none" }}/>
                    ); })}
                  </div>
                </div>
                <div style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 14px",borderRadius:isRetro?0:14,background:subbg,border:`1px solid ${border}` }}>
                  <div style={{ flex:1 }}><p style={{ margin:0,fontSize:13,fontWeight:500,color:textMain }}>Count towards budget</p><p style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>Turn off for gifts, transfers, investments</p></div>
                  <button role="switch" aria-checked={!ec.excludeFromBudget} aria-label="Count towards budget" onClick={() => set({ excludeFromBudget:!ec.excludeFromBudget })}
                    style={{ width:46,height:28,borderRadius:14,border:"none",cursor:"pointer",position:"relative",background:!ec.excludeFromBudget ? navAccent : cardBg,flexShrink:0 }}>
                    <span style={{ position:"absolute",top:3,left:!ec.excludeFromBudget ? 21 : 3,width:22,height:22,borderRadius:"50%",background:!ec.excludeFromBudget ? onAccent(navAccent) : textMute,transition:"left 0.15s" }}/>
                  </button>
                </div>
                <div style={{ display:"flex",gap:10 }}>
                  {!ec.isNew && !isOthers && (catDeleteConfirm === ec.orig
                    ? <button onClick={() => { haptic([10,20,10]); deleteCategory(ec.orig); setEditCat(null); setCatDeleteConfirm(null); }} style={{ height:50,padding:"0 14px",borderRadius:isRetro?0:14,background:"#DC2626",border:"none",color:"#fff",fontWeight:600,fontSize:13,cursor:"pointer",fontFamily:"inherit" }}>Delete — spends move to Others</button>
                    : <button onClick={() => { haptic(6); setCatDeleteConfirm(ec.orig); }} style={{ height:50,padding:"0 16px",borderRadius:isRetro?0:14,background:"none",border:`1px solid ${border}`,color:dark ? "#FCA5A5" : "#B91C1C",fontWeight:600,fontSize:14,display:"flex",alignItems:"center",gap:6,cursor:"pointer",fontFamily:"inherit" }}><TrashIcon/>Delete</button>)}
                  <button onClick={() => { haptic([10,20,10]); saveCatEdit(); }} style={{ flex:1,height:50,borderRadius:isRetro?0:14,background:navAccent,border:isRetro?`2px solid ${retroLine}`:"none",color:onAccent(navAccent),fontWeight:600,fontSize:15,cursor:"pointer",fontFamily:"inherit" }}>{ec.isNew ? "Add category" : "Save"}</button>
                </div>
              </div>
            </>
          );
        })()}

        {showImport && (
          <StatementImport categories={categories} expenses={expenses} banks={banks} cards={cards}
            onImport={importStatement} onClose={() => setShowImport(false)}
            dark={dark} cardBg={cardBg} border={border} textMain={textMain} textMute={textMute} subbg={subbg}
            inputBg={inputBg} inputBorder={inputBorder} accent={accent} isRetro={isRetro}/>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SETTINGS SHEET
        ════════════════════════════════════════════════════════════════ */}
        {showSettings && (
          <>
            <div onClick={() => setShowSettings(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.4)",zIndex:200,backdropFilter:"blur(2px)" }}/>
            <div style={{ position:"fixed",bottom:0,left:0,right:0,zIndex:201,background:cardBg,borderRadius:isRetro?"0":"20px 20px 0 0",padding:"0 0 env(safe-area-inset-bottom,20px)",boxShadow:"0 -8px 32px rgba(0,0,0,0.18)",display:"flex",flexDirection:"column",maxHeight:"88vh" }}>
              <div style={{ display:"flex",justifyContent:"center",padding:"12px 0 4px",flexShrink:0 }}><div style={{ width:36,height:4,borderRadius:99,background:dark?tn("#374151"):"#e5e7eb" }}/></div>
              <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",padding:"0 20px 8px",flexShrink:0 }}>
                <p style={{ margin:0,fontSize:18,fontWeight:600,color:textMain }}>Settings</p>
                <button onClick={() => setShowSettings(false)} aria-label="Close" style={{ width:40,height:40,borderRadius:isRetro?0:12,background:subbg,border:`1px solid ${border}`,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:textMain }}><XIcon/></button>
              </div>
              <div style={{ padding:"0 20px 16px",overflowY:"auto",WebkitOverflowScrolling:"touch" }}>

                {/* Profile / Avatar */}
                <div style={{ padding:"12px 0",borderBottom:`1px solid ${border}` }}>
                  <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:editingName?8:0 }}>
                    <div style={{ display:"flex",alignItems:"center",gap:10 }}>
                      {isRetro
                        ? <div style={{ width:48,height:48,background:avatarColor(userName,isRetro),border:`2px solid ${retroLine}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,fontWeight:800,color:retroLine,flexShrink:0 }}>{getInitials(userName)}</div>
                        : <div style={{ width:52,height:52,borderRadius:"50%",padding:2,background:TIERS[tier].card,flexShrink:0,boxSizing:"border-box" }}><div style={{ width:"100%",height:"100%",borderRadius:"50%",background:cardBg,display:"flex",alignItems:"center",justifyContent:"center",fontSize:17,fontWeight:600,color:textMain }}>{getInitials(userName)}</div></div>}
                      <div><p style={{ margin:0,fontSize:16,fontWeight:600,color:textMain }}>{userName||"Set your name"}</p><p style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>{TIERS[tier].name} tier · best streak {bestStreak} day{bestStreak === 1 ? "" : "s"}</p></div>
                    </div>
                    <button onClick={() => { setEditingName(e => !e); setNameInput(userName); }} style={btnSecondary}>{editingName?"Cancel":"Edit"}</button>
                  </div>
                  {editingName && (
                    <>
                      <div style={{ display:"flex",gap:6,marginBottom:10 }}>
                        <input value={nameInput} onChange={e => setNameInput(e.target.value)} placeholder="Your name" onKeyDown={e => e.key==="Enter"&&saveName()}
                          style={{ flex:1,background:dark?tn("#1f2937"):"#f8fafc",border:`1px solid ${dark?tn("#374151"):"#e5e7eb"}`,color:textMain,borderRadius:10,padding:"7px 12px",fontSize:13,outline:"none" }} autoFocus/>
                        <button onClick={saveName} style={{ background:accent,color:onAccent(accent),border:"none",borderRadius:10,padding:"7px 14px",fontSize:13,fontWeight:600,cursor:"pointer" }}>Save</button>
                      </div>
                    </>
                  )}
                </div>

                {/* UPI ID for split requests */}
                <div style={{ padding:"12px 0",borderBottom:`1px solid ${border}` }}>
                  <p style={{ margin:"0 0 6px",fontSize:14,color:textMain }}>Your UPI ID</p>
                  <input key={`upi-${myUpi}`} defaultValue={myUpi} placeholder="yourname@okhdfcbank" aria-label="Your UPI ID"
                    onBlur={e => saveMyUpi(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    style={{ ...inputStyle,fontSize:13,padding:"8px 12px" }}/>
                  <p style={{ margin:"4px 0 0",fontSize:11,color:textMute }}>Used for "Request" links when friends owe you in Split.</p>
                </div>

                {/* Quick rows */}
                <div style={{ margin:"12px 0",background:subbg,border:`1px solid ${border}`,borderRadius:isRetro?0:16,padding:"2px 14px" }}>
                  {[
                    [CAT_GLYPHS.groceries, "Categories", `${categories.length}`, () => { setShowSettings(false); setShowCatManager(true); }],
                    [ICON_PATHS.bell, "Alerts", `${Object.values(alertPrefs).filter(Boolean).length} on`, () => { setShowSettings(false); setNotifView("settings"); setShowNotifPanel(true); }],
                    [ICON_PATHS.users, "Split with friends", splits.length ? `${splits.length}` : "", () => { setShowSettings(false); setTab("split"); }],
                  ].map(([d, label, value, go], k) => (
                    <button key={label} onClick={() => { haptic(6); go(); }}
                      style={{ width:"100%",display:"flex",alignItems:"center",gap:12,padding:"11px 0",background:"none",border:"none",borderTop:k ? `1px solid ${border}` : "none",cursor:"pointer",color:textMain,textAlign:"left",fontFamily:"inherit" }}>
                      <span style={{ width:34,height:34,borderRadius:isRetro?0:10,background:cardBg,display:"flex",alignItems:"center",justifyContent:"center" }}><Glyph d={d} size={17}/></span>
                      <span style={{ flex:1,fontSize:14 }}>{label}</span><span style={{ fontSize:12,color:textMute }}>{value}</span>
                      <Glyph d={ICON_PATHS.chev} color={textMute} size={15}/>
                    </button>
                  ))}
                </div>

                {/* Privacy */}
                <div style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 0",borderBottom:`1px solid ${border}` }}>
                  <span style={{ display:"flex",color:textMute }}><Glyph d={ICON_PATHS.shield} size={16}/></span>
                  <div style={{ flex:1 }}><span style={{ fontSize:14,color:textMain }}>Hide balances</span><p style={{ margin:0,fontSize:11,color:textMute }}>Banks, cash, savings, card dues, net worth. Spending always shows.</p></div>
                  <button role="switch" aria-checked={hideAmounts} aria-label="Hide balances" onClick={() => { haptic(6); setPeeking(false); setHideAmounts(v => !v); }}
                    style={{ width:46,height:28,borderRadius:14,border:"none",cursor:"pointer",position:"relative",background:hideAmounts ? navAccent : subbg,flexShrink:0 }}>
                    <span style={{ position:"absolute",top:3,left:hideAmounts ? 21 : 3,width:22,height:22,borderRadius:"50%",background:hideAmounts ? onAccent(navAccent) : textMute,transition:"left 0.15s" }}/>
                  </button>
                </div>
                <div style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 0",borderBottom:`1px solid ${border}` }}>
                  <span style={{ display:"flex",color:textMute }}><Glyph d={ICON_PATHS.lock} size={16}/></span>
                  <div style={{ flex:1 }}><span style={{ fontSize:14,color:textMain }}>Hide again when the app opens</span><p style={{ margin:0,fontSize:11,color:textMute }}>Even if you showed them last time</p></div>
                  <button role="switch" aria-checked={hideOnOpen} aria-label="Hide again when the app opens" onClick={() => { haptic(6); setHideOnOpen(v => !v); }}
                    style={{ width:46,height:28,borderRadius:14,border:"none",cursor:"pointer",position:"relative",background:hideOnOpen ? navAccent : subbg,flexShrink:0 }}>
                    <span style={{ position:"absolute",top:3,left:hideOnOpen ? 21 : 3,width:22,height:22,borderRadius:"50%",background:hideOnOpen ? onAccent(navAccent) : textMute,transition:"left 0.15s" }}/>
                  </button>
                </div>

                {/* The Scene (F1 / DBZ) and Colour pickers lived here. Both were removed
                    along with the canvas streak game - the Retro toggle below is
                    now the only appearance option. */}

                <SettingsSection title="Travel mode" aria-label="Travel mode" open={modesOpen} onToggle={() => setModesOpen(o => !o)} border={border} textMain={textMain} textMute={textMute}
                  icon={<Glyph d={ICON_PATHS.plane} color={textMute} size={15}/>}>
                  {/* Travel mode */}
                  <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 0" }}>
                    <div style={{ display:"flex",alignItems:"center",gap:10 }}>
                      <Glyph d={ICON_PATHS.plane} color={textMute} size={15}/>
                      <div><span style={{ fontSize:14,color:textMain }}>Travel mode</span><p style={{ margin:0,fontSize:11,color:textMute }}>One page for the active trip: total, add form in foreign currency, its expenses only.</p></div>
                    </div>
                    <button onClick={() => { haptic(6); setTravelMode(tm => ({ ...tm, active: !tm.active })); setShowSettings(false); }} style={{ width:44,height:24,borderRadius:99,border:"none",cursor:"pointer",position:"relative",background:travelMode.active?"#f97316":"#e5e7eb",transition:"background 0.2s",flexShrink:0 }}>
                      <div style={{ position:"absolute",top:2,left:travelMode.active?22:2,width:20,height:20,borderRadius:"50%",background:"#fff",transition:"left 0.2s",boxShadow:"0 1px 4px rgba(0,0,0,0.2)" }}/>
                    </button>
                  </div>
                </SettingsSection>

                <SettingsSection title="Themes" aria-label="Themes" open={themesOpen} onToggle={() => setThemesOpen(o => !o)} border={border} textMain={textMain} textMute={textMute}
                  icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>}>
                  {/* Dark mode toggle */}
                  <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 0" }}>
                    <div style={{ display:"flex",alignItems:"center",gap:10 }}>{dark?<MoonIcon/>:<SunIcon/>}<span style={{ fontSize:14,color:textMain }}>Dark mode</span></div>
                    <button onClick={() => { haptic(6); setDark(d => !d); }} style={{ width:44,height:24,borderRadius:99,border:"none",cursor:"pointer",position:"relative",background:dark?"#4f46e5":"#e5e7eb",transition:"background 0.2s" }}>
                      <div style={{ position:"absolute",top:2,left:dark?22:2,width:20,height:20,borderRadius:"50%",background:"#fff",transition:"left 0.2s",boxShadow:"0 1px 4px rgba(0,0,0,0.2)" }}/>
                    </button>
                  </div>

                  {/* App style: 2.0 Black Card (default), 1.0 Classic, Retro. All work with Dark mode. */}
                  <div style={{ padding:"10px 0" }}>
                    <p style={{ margin:"0 0 8px",fontSize:14,color:textMain }}>App style</p>
                    <div role="radiogroup" aria-label="App style" style={{ display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:8 }}>
                      {[["luxe","2.0 Black Card","#0A0A0B","#6EE7B7"],["classic","1.0 Classic","#FFFFFF","#0369a1"],["retro","Retro",RETRO_THEME.bg,RETRO_THEME.orange]].map(([id,label,sw,acc]) => {
                        const on = themeStyle === id;
                        return (
                          <button key={id} role="radio" aria-checked={on} onClick={() => { haptic(6); setThemeStyle(id); }}
                            style={{ display:"flex",flexDirection:"column",alignItems:"center",gap:6,padding:"10px 6px",borderRadius:isRetro?0:12,cursor:"pointer",background:on?subbg:"none",border:`${on?2:1}px solid ${on?accent:border}`,color:textMain,fontSize:12,fontWeight:on?700:500,fontFamily:"inherit" }}>
                            <span aria-hidden="true" style={{ width:36,height:24,borderRadius:isRetro?0:6,background:sw,border:"1px solid rgba(127,127,127,0.35)",display:"flex",alignItems:"flex-end",justifyContent:"flex-end",padding:3,boxSizing:"border-box" }}>
                              <span style={{ width:10,height:10,borderRadius:isRetro?0:"50%",background:acc }}/>
                            </span>
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    <p style={{ margin:"6px 0 0",fontSize:11,color:textMute }}>Every style works with Dark mode. Switching style never changes your data.</p>
                  </div>
                </SettingsSection>

                <SettingsSection title="Data" aria-label="Data" open={dataOpen} onToggle={() => setDataOpen(o => !o)} border={border} textMain={textMain} textMute={textMute}
                  icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>}>
                  {/* Export backup */}
                  <button onClick={() => { haptic(6); exportData(); }}
                    style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"10px 0",background:"none",border:"none",cursor:"pointer" }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    <div style={{ flex:1,textAlign:"left" }}><p style={{ margin:0,fontSize:14,color:textMain }}>Export backup</p><p style={{ margin:0,fontSize:11,color:textMute }}>Download all your data as a file</p></div>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><polyline points="9 18 15 12 9 6"/></svg>
                  </button>

                  {/* Bank statement CSV import */}
                  <button onClick={() => { haptic(6); setShowSettings(false); setShowImport(true); }}
                    style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"10px 0",background:"none",border:"none",cursor:"pointer" }}>
                    <Glyph d={ICON_PATHS.file} color={textMute} size={16}/>
                    <div style={{ flex:1,textAlign:"left" }}><p style={{ margin:0,fontSize:14,color:textMain }}>Import bank statement</p><p style={{ margin:0,fontSize:11,color:textMute }}>Add spends from your bank's CSV export</p></div>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><polyline points="9 18 15 12 9 6"/></svg>
                  </button>

                  {/* Import / restore */}
                  <button onClick={() => { haptic(6); triggerImport(); }}
                    style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"10px 0",background:"none",border:"none",cursor:"pointer" }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                    <div style={{ flex:1,textAlign:"left" }}><p style={{ margin:0,fontSize:14,color:textMain }}>Import / restore</p><p style={{ margin:0,fontSize:11,color:textMute }}>Replace current data with a backup file</p></div>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><polyline points="9 18 15 12 9 6"/></svg>
                  </button>
                  <input ref={importInputRef} type="file" accept="application/json,.json" onChange={handleImportFile} style={{ display:"none" }}/>
                  <p style={{ margin:"2px 0 0",fontSize:11,color:textMute }}>Importing overwrites everything currently on this device with the backup file.</p>
                </SettingsSection>

                <SettingsSection title="Security" aria-label="Security" open={securityOpen} onToggle={() => setSecurityOpen(o => !o)} border={border} textMain={textMain} textMute={textMute}
                  icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>}>
                  {/* Change PIN */}
                  <button onClick={() => { resetPin(); setShowSettings(false); }}
                    style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"10px 0",background:"none",border:"none",cursor:"pointer" }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                    <div style={{ flex:1,textAlign:"left" }}><p style={{ margin:0,fontSize:14,color:textMain }}>{hasStoredPin() ? "Change PIN" : "Set up a PIN"}</p><p style={{ margin:0,fontSize:11,color:textMute }}>{hasStoredPin() ? "Clears the current PIN and biometrics" : "Lock the app with a 4- or 6-digit PIN"}</p></div>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><polyline points="9 18 15 12 9 6"/></svg>
                  </button>

                  {/* Reset biometrics */}
                  <button onClick={() => { resetBiometric(); setShowSettings(false); }}
                    style={{ width:"100%",display:"flex",alignItems:"center",gap:10,padding:"10px 0",background:"none",border:"none",cursor:"pointer" }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><path d="M12 11c0 3.517-1.009 6.799-2.753 9.571"/><path d="M5.477 5.938A9 9 0 0 1 21 12"/><path d="M3 3l18 18"/></svg>
                    <div style={{ flex:1,textAlign:"left" }}><p style={{ margin:0,fontSize:14,color:textMain }}>Reset biometrics</p><p style={{ margin:0,fontSize:11,color:textMute }}>Re-register Face ID / fingerprint</p></div>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={textMute} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><polyline points="9 18 15 12 9 6"/></svg>
                  </button>
                </SettingsSection>

                <p style={{ margin:"16px 0 0",fontSize:11,color:textMute,textAlign:"center" }}>mySpendr 2.0 (v4.6) · your money, your streak</p>
              </div>
            </div>
          </>
        )}

        {/* ════════════════════════════════════════════════════════════════
            BOTTOM NAV - hidden in simple mode and travel mode (both single-page)
        ════════════════════════════════════════════════════════════════ */}
        {!travelMode.active && (
        <div style={{ position:"fixed",bottom:0,left:0,right:0,background:isRetro?(dark?"rgba(27,27,27,0.97)":"rgba(244,241,230,0.96)"):isLuxe?LX.nav:dark?"rgba(3,7,18,0.92)":"rgba(255,255,255,0.92)",backdropFilter:"blur(16px)",WebkitBackdropFilter:"blur(16px)",borderTop:isRetro?`3px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:`1px solid ${border}`,boxShadow:isRetro?"0 -3px 0px 0px rgba(14,28,84,0.06)":"none",display:"flex",alignItems:"stretch",zIndex:100,paddingBottom:"env(safe-area-inset-bottom,0px)" }}>
          {[
            { id:"home",      label:"Home",    icon:<HomeIcon size={22}/> },
            { id:"expenses",  label:"Expenses",icon:<ListIcon size={22}/> },
            { id:"scanvoice", label:"Add",     icon:<div style={{ width:52,height:52,flexShrink:0,borderRadius:isRetro?0:isLuxe?18:"50%",background:navAccent,display:"flex",alignItems:"center",justifyContent:"center",boxShadow:isRetro?rShadow(3):isLuxe?"0 6px 18px rgba(0,0,0,0.3)":"0 4px 16px rgba(0,0,0,0.25)",marginTop:-20,border:isRetro?`2.5px solid ${(dark?RETRO_THEME_DARK.border:RETRO_THEME.border)}`:isLuxe?`3px solid ${bg}`:`3px solid ${dark?tn("#030712"):"#fff"}` }}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={onAccent(navAccent)} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ display:"block",flexShrink:0 }}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></div> },
            // FIX (mobile icon fit): "Bills & Loans" at nowrap didn't fit a 1/5-width
            // tab on narrow phones — it spilled past the button's edge and visually
            // overlapped the "My Pot" icon next to it. Shortened to fit one line.
            { id:"bills",       label:"Bills",   icon:<EmiIcon size={22}/> },
            { id:"pot",       label:"My Pot",  icon:<WalletIcon size={22}/> },
          ].map(({ id, label, icon }) => {
            const active = tab===id;
            const isScan = id==="scanvoice";
            return (
              <button key={id} onClick={() => { haptic(6); setTab(id); }}
                style={{ flex:1,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:isScan?0:3,
                  padding:isScan?"0 0 4px":"8px 4px 8px",
                  margin:isRetro&&!isScan?"6px 3px":0,
                  background:isRetro&&active&&!isScan?`${navAccent}2E`:"none",
                  border:isRetro&&active&&!isScan?`2px solid ${navAccent}`:"none",
                  cursor:"pointer",color:active&&!isScan?navAccent:(isRetro?(dark?RETRO_THEME_DARK.textMute:RETRO_THEME.textMute):textMute),
                  transition:"color 0.15s, background 0.15s",minWidth:0,
                  // FIX: overflow:hidden is only a safety net for the text label (below) so it can't
                  // spill into the next tab. The Add button has no label — it's a circle that
                  // deliberately pokes above the bar via marginTop:-20 — so hidden here was clipping
                  // off its top edge. Keep it visible just for that one button.
                  overflow:isScan?"visible":"hidden",position:"relative" }}>
                {icon}
                {/* FIX (mobile icon fit): overflow:hidden + ellipsis on the button/label
                    is a safety net — a nowrap label can never again spill outside its
                    tab and overlap the icon in the next one, no matter the screen width. */}
                {!isScan && <span style={{ fontSize:10,fontWeight:active?800:isRetro?600:500,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",maxWidth:"100%",letterSpacing:isRetro?"0.02em":0 }}>{label}</span>}
                {active&&!isScan && (isRetro
                  ? null
                  : <div style={{ position:"absolute",bottom:0,left:"50%",transform:"translateX(-50%)",width:20,height:2,borderRadius:99,background:accent }}/>
                )}
              </button>
            );
          })}
        </div>
        )}
        {/* Nav spacer - only needed when the nav is actually on screen */}
        {!travelMode.active && <div style={{ height:72 }}/>}
      </div>
    </ErrorBoundary>
  );
}
