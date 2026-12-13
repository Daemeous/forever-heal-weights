// Spell rank calculator: the workbook's 'Spell ranks' sheet formulas applied to docs/ranks.js (FOREVER_RANKS).
// Column letters in the comments are the sheet's, so the two can be checked against each other.
(function (root) {
  "use strict";
  var DR = { full: 17, per: 0.05, floor: 0.10 };          // downrank rule at level 60 (sheet: Assumptions G9 / G10 / I10)
  function downrank(learn) { return Math.max(DR.floor, Math.min(1, 1 - DR.per * (60 - learn - DR.full))); }   // H

  // defaults = the sheet's inputs: 5% base crit + 10.43% gear crit + Intellect crit (class base Int + 247 gear Int) x 1.1
  function defaults(RANKS, bi) {
    var b = RANKS.builds[bi], M = RANKS.meta;
    var intCrit = (b.baseInt + M.gearInt) * M.intTalent * M.critPerInt[b.cls];
    return {
      bonus: 405,                                          // Assumptions I8
      crit: Math.round((5 + 146 / 14 + intCrit) * 100) / 100,
      spirit: b.cls === "Druid" ? 300 : 159,              // E6 (Bloom) / B10 (Spiritual Guidance: 25% of 125 + 34)
      maxMana: 6800.5,                                     // B8 (Shaman, Water Shield globes)
      wsPct: 2, wsIcd: 3.5,                                // B9 / C9
      threshold: 80,                                       // Spell ranks H1
    };
  }

  // in: {bonus, crit (%, before talents), spirit, maxMana, wsPct, wsIcd, threshold (%)}
  function calc(RANKS, bi, inp) {
    var b = RANKS.builds[bi], M = RANKS.meta, out = [];
    var critBase = inp.crit / 100;
    var bonus = inp.bonus + (b.sg ? 0.25 * inp.spirit : 0);   // Holy Priest: Spiritual Guidance
    var cm = function (add) { return Math.min(1, critBase + (add || 0)); };
    var hsMaxMana = null;                                       // Light's Vigil combo adds the max-rank Holy Shock cast
    b.spells.forEach(function (sp) {
      var m = sp.mod, rows = [], n = m.n || 1;
      sp.ranks.forEach(function (rk) {
        var f = downrank(rk.l), c = cm(m.add), P, I, K, healPer;
        if (rk.mix) {                                           // direct + HoT
          var dp = (rk.mix[0] + bonus * rk.mix[2] * f) * m.Td, hp = (rk.mix[1] + bonus * rk.mix[3] * f) * m.Th;
          healPer = dp * (1 + m.cb * c) + hp * (1 + m.cb * cm(m.h_add));
          I = Math.round((rk.mix[0] + rk.mix[1]) * 10) / 10; K = rk.mix[2] + rk.mix[3];
        } else {
          I = rk.I; K = rk.K;
          healPer = (I + bonus * K * f) * m.T * (m.cb ? 1 + m.cb * c : 1);                    // N, O
        }
        P = healPer * n + (m.bloom ? inp.spirit * (1 + m.cb * cm(M.bloomCritAdd)) : 0);       // P (+ Bloom, which crits)
        var t = rk.t, pcrit = null;
        if (m.ws) {                                             // Water Shield: P(a crit this cast), cut by its cooldown
          var praw = 1 - Math.pow(1 - c, m.ws);
          pcrit = praw / (1 + (Math.ceil(inp.wsIcd / t) - 1) * praw);
        }
        var Q = pcrit != null ? t + 1.5 / 3 * pcrit : t;      // + a third of a 1.5 sec recast per globe
        var R = (m.illum ? rk.mana - (m.illum === true ? 0.5 : m.illum) * c * (rk.base != null ? rk.base : rk.mana) : rk.mana) - (pcrit != null ? inp.wsPct / 100 * inp.maxMana * pcrit : 0);
        if (m.lv && hsMaxMana != null) R += hsMaxMana;
        rows.push({ build: b.build, cls: b.cls, spell: sp.n, rank: rk.r, learn: rk.l, id: rk.id, factor: f, heal: P, time: Q, mana: R,
                    hps: P / Q, hpm: R > 0 ? P / R : null, note: sp.note });
      });
      var top = rows[rows.length - 1];
      top.max = true;
      if (sp.n === "Holy Shock") hsMaxMana = top.mana;
      var best = -1, bestI = -1;
      rows.forEach(function (x, i) {
        x.hpsRel = x.hps / top.hps;                                                            // U
        x.hpmRel = x.hpm != null && top.hpm != null ? x.hpm / top.hpm : null;                 // V
        if (x.hpm != null && x.hpsRel >= inp.threshold / 100 - 1e-12 && x.hpm > best) { best = x.hpm; bestI = i; }   // W
      });
      if (bestI >= 0) rows[bestI].best = true;
      out = out.concat(rows);
    });
    return out;
  }

  var api = { calc: calc, defaults: defaults, downrank: downrank };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ForeverRanks = api;
})(this);
