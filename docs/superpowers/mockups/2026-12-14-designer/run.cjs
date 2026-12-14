// Stand-in runtime: runs the artboard's logic class in Node and checks numbers.
const fs = require('fs');
const path = process.argv[2];
const html = fs.readFileSync(path, 'utf8');
const m = html.match(/<script type="text\/x-dc" data-dc-script[^>]*>([\s\S]*?)<\/script>/);
if (!m) throw new Error('no script');
const src = m[1];

class DCLogic {
  constructor(props) { this.props = props || {}; this.state = {}; }
  setState(p) { const v = typeof p === 'function' ? p(this.state) : p; this.state = Object.assign({}, this.state, v); }
  forceUpdate() {}
}
const timers = [];
const sandbox = {
  DCLogic, performance: { now: () => Date.now() },
  requestAnimationFrame: () => 0, setTimeout: (f) => { timers.push(f); return 0; },
  console,
};
const fn = new Function(...Object.keys(sandbox), src + '\nreturn { Component, evaluate, check, cutRows, panelInfo, frac, parseIn, STARTERS, startDoc, jointScene, tenonSpec, hatchPath, railOf, jointFacts, stileLayout, hwOverJoint, describeChanges, panelZ };');
const L = fn(...Object.values(sandbox));

let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); }
function near(a, b, tol = 1e-3) { return Math.abs(a - b) <= tol; }
const copy = (d) => JSON.parse(JSON.stringify(d));

// --- golden numbers ---
const three = L.startDoc(L.STARTERS[0]);
let ev = L.evaluate(three, three.nums);
let cl = L.cutRows(three, three.nums, ev);
const row = (c, k) => c.rows.find((r) => r.key === k);
ok(near(row(cl, 'stiles').L, 80) && near(row(cl, 'stiles').W, 5), 'stiles 80 x 5');
ok(near(row(cl, 'railTop').L, 38), 'top rail 38 long');
ok(near(row(cl, 'railBottom').L, 38) && near(row(cl, 'railBottom').W, 10), 'bottom rail 38 x 10');
ok(row(cl, 'mids').qty === 2 && near(row(cl, 'mids').L, 38), 'two middle rails 38');
ok(row(cl, 'panels').qty === 3, 'three panels');
ok(near(ev.openings[0][1] - ev.openings[0][0], 55 / 3, 1e-4), 'opening 18.333 tall');
ok(near(ev.openings[0][0], 10) && near(ev.openings[2][1], 75), 'openings from 10 to 75');
let pi = L.panelInfo(three, three.nums, ev);
ok(near(pi.mv, 5 / 16) && near(pi.crossR, 18 + 11 / 32), 'movement rounds up to 5/16, opening to 18 11/32');
ok(near(row(cl, 'panels').L, 32.875) && near(row(cl, 'panels').W, 19 + 1 / 32), 'panel blank 32 7/8 along x 19 1/32 across (18 11/32 + 1 - 5/16)');
ok(near(pi.bearing, 11 / 32) && near(pi.settle, 3 / 16), 'bearing 11/32 pinned, 3/16 if it drops');
ok(!row(cl, 'panels').warn, 'no shallow warning at 1/2 groove');
ok(row(cl, 'panels').notes.some((t) => /Pin each panel at mid-height/.test(t)) && row(cl, 'panels').notes.some((t) => /cut dry/.test(t)), 'panel notes: pin it, sized for stock cut dry');
ok(row(cl, 'railTop').notes.some((t) => t === '32″ between shoulders'), 'rail note: 32 between shoulders');
const mid = ev.parts.find((p) => p.id === 'mid1');
ok(near((mid.box[0][1] + mid.box[1][1]) / 2, 54.1667, 1e-3), 'middle rail 2 centred at 54.1667');
{
  const d = copy(three); d.cutAt = 'humid'; const c = L.cutRows(d, d.nums, L.evaluate(d, d.nums));
  ok(near(row(c, 'panels').W, 19 + 11 / 32), 'cut humid: blank 19 11/32, the full fit');
  d.cutAt = 'mid'; const c2 = L.cutRows(d, d.nums, L.evaluate(d, d.nums));
  ok(near(row(c2, 'panels').W, 19 + 3 / 16), 'cut in between: blank 19 3/16');
}

let d2 = copy(three); d2.nums.width = 36;
cl = L.cutRows(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(near(row(cl, 'railTop').L, 32) && near(L.evaluate(d2, d2.nums).span, 26), 'width 36: rails 32, panels 26 wide');
d2 = copy(three); d2.nums.mid_rails = 3;
ev = L.evaluate(d2, d2.nums);
ok(ev.openings.length === 4 && near(ev.openings[0][1] - ev.openings[0][0], 12.5), 'three middle rails: 4 panels 12.5 tall');
const shaker = L.startDoc(L.STARTERS[1]);
ev = L.evaluate(shaker, shaker.nums); cl = L.cutRows(shaker, shaker.nums, ev);
ok(near(row(cl, 'railTop').L, 11.25), 'shaker rails 11.25');
ok(near(row(cl, 'panels').W, 11.125) && near(row(cl, 'panels').L, 25.625), 'shaker panel 25 5/8 along x 11 1/8 across');
ok(near(L.panelInfo(shaker, shaker.nums, ev).bearing, 5 / 16), 'shaker bearing 5/16');

// --- the engine's joint layout ---
{
  const n = three.nums;
  const top = L.tenonSpec(three, 'mt', 'top', 75, 80, n);
  ok(top.length === 2 && top[0].haunch && near(top[0].y[0], 78.875) && near(top[0].y[1], 80) && near(top[1].y[0], 75.5) && near(top[1].y[1], 78.875) && near(top[1].len, 3), 'top rail: 1/2 shoulder, 3 3/8 tenon, 1 1/8 haunch');
  const bot = L.tenonSpec(three, 'twin', 'bottom', 0, 10, n).map((t) => [t.y[0], t.y[1], t.len]).sort((a, b) => a[0] - b[0]);
  ok(bot.length === 4 && [[0, 2.375, 0.5], [2.375, 4.75, 3], [4.75, 7.125, 0.5], [7.125, 9.5, 3]].every((e, i) => e.every((v, j) => near(bot[i][j], v))), 'bottom rail: four bands of 2 3/8 (haunch, tenon, stub, tenon), 1/2 shoulder: ' + JSON.stringify(bot));
  const md = L.tenonSpec(three, 'mt', 'mid', 25, 30, n);
  ok(md.length === 1 && near(md[0].y[0], 25.5) && near(md[0].y[1], 29.5), 'middle rail: 4″ tenon, no haunch');
  const own = copy(three); own.haunch = { top: 1.25 };
  ok(near(L.tenonSpec(own, 'mt', 'top', 75, 80, n)[0].y[0], 78.75), 'a haunch you set is used');
  const lz = L.tenonSpec(three, 'loose', 'top', 75, 80, n);
  ok(lz.length === 1 && lz[0].loose && near(lz[0].y[0], 75.5) && near(lz[0].y[1], 78.875), 'loose tenon: same band, no haunch piece');
}

// --- refusals and new rules ---
d2 = copy(three); d2.nums.stile_w = 22;
ok(/stiles/.test((L.check(d2, d2.nums) || {}).msg || ''), 'stile 22 refused: ' + (L.check(d2, d2.nums) || {}).msg);
[0, -1, 1.5].forEach((c) => { const d = copy(three); d.nums.mid_rails = c; const r = L.check(d, d.nums); ok(r && /single panel/.test(r.msg) && r.fix === 'removeMid', 'count ' + c + ' refused with remove-rail fix'); });
d2 = copy(three); d2.nums.tenon_len = 5;
ok((L.check(d2, d2.nums) || {}).fix === 'through', 'blind 5″ tenon in a 5″ stile refused with a through fix');
d2.through = true; d2.nums.tenon_len = 3;
cl = L.cutRows(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(!L.check(d2, d2.nums) && near(row(cl, 'railTop').L, 42) && /through/.test(row(cl, 'railTop').notes.join(' ')), 'through tenons: rail 42, the full door width');
d2 = copy(three); d2.nums.panel_t = 0.75;
ok(!L.check(d2, d2.nums), 'a 3/4 panel in a 1/2 groove is allowed (rabbeted)');
pi = L.panelInfo(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(pi.rabbet && near(pi.rabW, 0.625) && near(L.panelZ(d2.nums)[0], 0.625) && near(L.panelZ(d2.nums)[1], 1.375), 'rabbet 5/8 wide; panel from the groove back wall 5/8 to 1 3/8');
cl = L.cutRows(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(row(cl, 'panels').notes.some((t) => /Rabbet the front edges to a 1\/2″ tongue, 5\/8″ wide/.test(t)), 'cut list says to rabbet the panel');
d2.nums.panel_t = 1.25;
ok(/proud/.test((L.check(d2, d2.nums) || {}).msg || ''), 'a 1 1/4 panel would stand proud: refused');
d2 = copy(three); d2.nums.tenon_t = 1.75;
ok(/as thick as/.test((L.check(d2, d2.nums) || {}).msg || ''), 'tenon as thick as the stock refused');
d2 = copy(three); d2.nums.groove_d = 0.375;
cl = L.cutRows(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(row(cl, 'panels').warn && /7\/32″/.test(row(cl, 'panels').warn) && !/\d\.\d/.test(row(cl, 'panels').warn), 'groove 3/8 flat-sawn warns at 7/32, no decimals: ' + row(cl, 'panels').warn);
d2.sawn = 'quarter'; cl = L.cutRows(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(!row(cl, 'panels').warn, 'quartersawn clears the warning');
d2 = copy(three); d2.joints.top = 'loose';
cl = L.cutRows(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(near(row(cl, 'railTop').L, 32) && row(cl, 'loose-top') && row(cl, 'loose-top').qty === 2 && near(row(cl, 'loose-top').L, 5.9375) && near(row(cl, 'loose-top').W, 3.375), 'loose tenon: top rail 32, two loose tenons 5 15/16 x 3 3/8');
d2 = copy(three); d2.joints.top = 'butt';
cl = L.cutRows(d2, d2.nums, L.evaluate(d2, d2.nums));
ok(/screws or dowels/.test(row(cl, 'railTop').notes.join(' ')), 'butt joint says it needs fasteners');
ok(near(L.parseIn('41 1/2'), 41.5) && near(L.parseIn('41-1/2'), 41.5) && near(L.parseIn('3/8'), 0.375) && near(L.parseIn('1.75"'), 1.75), 'parses inch text');
ok(L.frac(18 + 1 / 3).s === '18 11/32' && L.frac(0.375).s === '3/8' && L.frac(1.75).s === '1 3/4', 'formats fractions: ' + L.frac(18 + 1 / 3).s);
{
  const lay = L.stileLayout(three, three.nums, L.evaluate(three, three.nums));
  ok(lay.length === 4 && lay[0].name === 'Bottom rail' && lay[0].morts.length === 2 && near(lay[0].morts[0][0], 2.375) && near(lay[3].morts[0][1], 78.875), 'stile layout: 4 rails bottom to top; bottom rail has 2 mortises from 2 3/8; top mortise ends at 78 7/8');
}

// --- the component renders in each state ---
const c = new L.Component({});
const rv = () => c.renderVals();
let v = rv();
ok(v.faces.length > 20 && v.labels.length === 3, 'renders the whole door: ' + v.faces.length + ' faces, ' + v.labels.length + ' labels');
ok(v.rows.length === 5 && v.groups.length === 4 && v.layout.length === 4, 'cut list rows ' + v.rows.length + ', number groups ' + v.groups.length + ', stile layout rows ' + v.layout.length);
ok(v.tabs.length === 1 && v.tabs[0].current && /Saved in the Front hall job/.test(v.savedText), 'one door in the job, saved');
ok(v.card.isDoor && v.woods.length === 2, 'door card offers the wood');
c.pickPart('railTop'); v = rv();
ok(v.card.isRail && v.card.full && v.labels.length === 5 && v.dashes.length > 0, 'top rail picked: ' + v.labels.length + ' labels, dashed tenons ' + v.dashes.length);
ok(v.card.joints.length === 5 && v.card.joints.some((j) => j.label === 'Double tenons') && v.card.joints.some((j) => j.key === 'loose') && /screws or dowels/.test(v.card.joints.find((j) => j.key === 'butt').add), 'five joints: double tenons, loose tenon, butt needs fasteners');
const lenLab = v.labels.find((l) => l.cls === 'follows' && l.f.s === '38');
ok(!!lenLab, 'rail shows 38 as a follows number');
lenLab.click(); v = rv();
ok(v.hasWhy && v.whyToks.length >= 5, 'why opens: ' + v.whyTitle);
v.onAppKey({ key: 'Escape' }); v = rv();
ok(!v.hasWhy, 'Escape closes the why popover');
c.pickPart('railTop'); v = rv();
v.labels.find((l) => l.cls === 'follows' && l.f.s === '38').click(); v = rv();
const spanTok = v.whyToks.find((t) => t.isNum && t.cls === 'follows');
spanTok.click(); v = rv();
ok(v.whyCanBack && v.whyTitle === 'Between the stiles', 'drill into between the stiles');
v.card.joints.find((j) => j.key === 'stub').pick(); v = rv();
ok(v.rows.find((r) => r.key === 'railTop').Lf.s === '33', 'stub tenon shortens top rail to 33');
ok(v.hasChanged && v.chItems.some((x) => /Top rail: 33″ long \(was 38″\)/.test(x.text)), 'what changed: ' + v.chItems.map((x) => x.text).join(' | '));
v.closeJoint(); v = rv();
c.startEdit('stile_w', 'col'); c.setState({ editDraft: '22' }); c.commitEdit(); v = rv();
ok(v.hasRefusal && c.state.doc.nums.stile_w === 5, 'typing 22 for stile width is refused, door unchanged');
v.dismissRefusal(); v = rv();
c.startEdit('width', 'col'); c.setState({ editDraft: '36' }); c.commitEdit(); v = rv();
ok(c.state.doc.nums.width === 36 && v.rows.find((r) => r.key === 'mids').Lf.s === '32', 'width 36 commits; middle rails 32');
v.midDec(); v = rv(); v.midDec(); v = rv();
ok(!v.hasRefusal && c.state.doc.hasMid === false && v.rows.find((r) => r.key === 'panels').qty === 1 && /Removed the middle rail/.test(c.state.toast), 'minus at one middle rail removes it: one panel');
v.undo(); v = rv();
ok(c.state.doc.hasMid === true && c.state.doc.nums.mid_rails === 1, 'undo brings the middle rail back');
c.startEdit('mid_rails', 'col'); c.setState({ editDraft: '0' }); c.commitEdit(); v = rv();
ok(v.hasRefusal && v.refusalHasFix, 'typing 0 middle rails is refused with a fix');
v.refusalFix(); v = rv();
ok(c.state.doc.hasMid === false, 'the fix removes the middle rail');
v.undo(); v = rv();
c.pickPart('panel0'); v = rv();
ok(v.card.isPanel && v.card.eqs.length === 3, 'panel card has 3 equations');
const across = v.card.eqs[0].toks.filter((t) => t.isNum).map((t) => t.f ? t.f.s : t.plain);
const nv = across.map((s) => L.parseIn(s));
ok(across.length === 5 && near(nv[0] + nv[1] * nv[2] - nv[3], nv[4], 1e-9), 'across the grain adds up as shown: ' + across.join(' '));
v.setQuarter(); v = rv();
ok(c.state.doc.sawn === 'quarter', 'quartersawn set');
v.setHumid(); v = rv();
ok(c.state.doc.cutAt === 'humid' && v.card.eqs[0].toks.filter((t) => t.isOp && t.s === '−').length === 0 && /cut humid/.test(v.card.cutAtText), 'cut humid: no movement taken off');
v.setUpDown(); v = rv();
ok(c.state.doc.grain === 'y', 'grain set to up and down');
v.stripsInc(); v = rv();
ok(c.state.doc.strips === 5 && v.strips === 5, 'five strips');
v.undo(); v = rv(); v.undo(); v = rv(); v.undo(); v = rv(); v.undo(); v = rv();
ok(c.state.doc.grain === 'x' && c.state.doc.cutAt === 'dry' && c.state.doc.sawn === 'flat', 'undo walks the panel choices back');
// hardware: fake a placement directly
c.pickPart(null); v = rv();
c.stageEl = { getBoundingClientRect: () => ({ left: 0, top: 0 }) };
const pr = c.proj; const b = c.boxes.stileL;
const P = (p) => [pr.ox + pr.s * (p[0] * pr.cm.r[0] + p[1] * pr.cm.r[1] + p[2] * pr.cm.r[2]), pr.oy - pr.s * (p[0] * pr.cm.u[0] + p[1] * pr.cm.u[1] + p[2] * pr.cm.u[2])];
const sp = P([2.2, 36.9, b.mx[2]]);
c.placeHw('cup', { part: 'stileL', axis: 2, sign: 1 }, sp[0], sp[1]); v = rv();
const hw = c.state.doc.hardware[0];
ok(hw && hw.along.from === 'min' && near(hw.along.dist, 36) && hw.across.from === 'min' && near(hw.across.dist, 2.5), 'cup pull snaps to 36 up and the stile centre, from the door edges: ' + JSON.stringify(hw && [hw.along, hw.across]));
ok(v.card.isHw && v.labels.length === 2 && v.hwRows.length === 1 && /2 1\/2″ from the left edge of the door/.test(v.card.place) && /36″ up from the bottom/i.test(v.card.place), 'hardware card: ' + v.card.place);
ok(v.card.canMirror, 'offers the other face');
v.mirrorHw(); v = rv();
ok(c.state.doc.hardware.length === 2 && c.state.doc.hardware[1].sign === -1 && !v.card.canMirror, 'a second pull on the back face');
const low = P([2.5, 7, b.mx[2]]);
c.placeHw('cup', { part: 'stileL', axis: 2, sign: 1 }, low[0], low[1]); v = rv();
ok(v.card.hasHwWarn && /bottom rail’s tenon: keep its recess and screws under 5\/8″/.test(v.card.hwWarn), 'pull over the bottom tenon warns: ' + v.card.hwWarn);
c.placeHw('cup', { part: 'panel0', axis: 2, sign: 1 }, sp[0], sp[1]); v = rv();
ok(v.hasRefusal, 'hardware on a panel refused');
v.dismissRefusal(); v = rv();
v.toggleApart(); v = rv();
ok(v.faces.length > 40, 'pulled apart renders tenons: ' + v.faces.length + ' faces');
v.hwTypes[1].keyd({ key: 'Enter', preventDefault() {} }); v = rv();
ok(c.state.armed === 'cup', 'Enter on a tray item arms it');
v.onAppKey({ key: 'Escape' }); v = rv();
ok(!c.state.armed, 'Escape disarms it');
v.openShelf(); v = rv();
ok(v.shelf.length === 3 && v.shelf[0].rects.length > 5, 'shelf shows 3 doors');
v.shelf[2].use(); v = rv();
ok(c.state.doc.kind === 'slab' && v.rows.length === 1 && v.groups.length === 1 && v.tabs.length === 2 && v.tabs[1].current, 'slab door opens as a second door in the job');
v.tabs[0].pick(); v = rv();
ok(c.state.doc.kind === 'frame' && c.state.doc.hardware.length === 3 && c.state.doc.nums.width === 36, 'the pocket door is still there, as left');
v.tabs[1].pick(); v = rv();
v.startSave(); v = rv(); c.doSaveNow(); v = rv();
ok(c.state.saved.length === 1 && v.shelf.length === 4, 'save adds a style to the shelf');
['viewFront', 'viewSide', 'viewTop', 'viewCorner'].forEach((k) => { v[k](); v = rv(); ok(v.faces.length > 0, k + ' renders ' + v.faces.length + ' faces'); });
v.shelf[1].use(); v = rv();
ok(v.groups.some((g) => g.rows.some((r) => r.isNote)), 'shaker shows stub-tenon note in Joints');
c.pickPart('railTop'); v = rv();
ok(v.labels.some((l) => l.cls === 'yours' && l.f.s === '3/8'), 'shaker rail shows stub tenon 3/8 as yours');

// --- joint close-up: geometry ---
function overlaps(a, b) { for (let i = 0; i < 3; i++) if (a.mx[i] <= b.mn[i] + 1e-7 || b.mx[i] <= a.mn[i] + 1e-7) return false; return true; }
const mk = (f) => { const d = L.startDoc(L.STARTERS[0]); f(d); return d; };
const variants = [
  ['three', L.startDoc(L.STARTERS[0])],
  ['three, 3/8 groove', mk((d) => { d.nums.groove_d = 0.375; })],
  ['three, stub', mk((d) => { d.joints = { top: 'stub', bottom: 'stub', mid: 'stub' }; })],
  ['three, butt + 1/4 panel', mk((d) => { d.joints = { top: 'butt', bottom: 'butt', mid: 'twin' }; d.nums.panel_t = 0.25; })],
  ['three, loose', mk((d) => { d.joints = { top: 'loose', bottom: 'loose', mid: 'loose' }; })],
  ['three, through', mk((d) => { d.through = true; })],
  ['three, 3/4 rabbeted panel', mk((d) => { d.nums.panel_t = 0.75; })],
  ['three, 5/8 tenon in a 1/2 groove', mk((d) => { d.nums.tenon_t = 0.625; d.haunch = { top: 1.5 }; })],
  ['shaker', L.startDoc(L.STARTERS[1])],
  ['shaker, 1/4 groove', (() => { const d = L.startDoc(L.STARTERS[1]); d.nums.groove_d = 0.25; return d; })()],
];
variants.forEach(([name, d]) => {
  ok(!L.check(d, d.nums), name + ' is a valid door');
  const e = L.evaluate(d, d.nums);
  ['top', 'bottom', 'mid'].filter((w) => L.railOf(e, w)).forEach((w) => {
    ['apart', 'together', 'cut'].forEach((mode) => {
      const js = L.jointScene(d, d.nums, e, w, mode);
      let bad = 0;
      for (let i = 0; i < js.shapes.length; i++) for (let j = i + 1; j < js.shapes.length; j++) if (overlaps(js.shapes[i], js.shapes[j])) bad++;
      const faces = js.shapes.reduce((s, sh) => s + sh.faces.length, 0);
      const cutOk = mode !== 'cut' || js.shapes.every((sh) => sh.mx[2] <= d.nums.thick / 2 + 1e-9);
      const pieces = new Set(js.shapes.map((sh) => sh.piece));
      ok(bad === 0 && pieces.has('stile') && pieces.has('rail') && pieces.has('panel') && faces > 20 && cutOk, `${name} ${w} ${mode}: ${js.shapes.length} blocks, ${faces} faces, ${bad} overlaps`);
    });
  });
});
{
  const d = L.startDoc(L.STARTERS[0]), e = L.evaluate(d, d.nums);
  let js = L.jointScene(d, d.nums, e, 'top', 'apart');
  ok(near(js.meta.sx, -4), 'apart: stile pulled 1″ past the 3″ tenon');
  // the stile's outer edge is one flat face: its edges trace just the outline, no seams
  const outer = []; js.shapes.filter((s) => s.piece === 'stile').forEach((s) => s.faces.forEach((f) => { if (f.axis === 0 && f.sign < 0) outer.push(f); }));
  const segs = outer.reduce((a, f) => a.concat(f.edges), []);
  const len = segs.reduce((s, g) => s + Math.hypot(g[1][0] - g[0][0], g[1][1] - g[0][1], g[1][2] - g[0][2]), 0);
  const H = js.meta.sy1 - js.meta.sy0;
  ok(near(len, 2 * H + 2 * d.nums.thick), 'stile outer edge draws only its outline (' + len.toFixed(3) + ' of edge)');
  // cut in half: the rail and its own tenon share one section, no line between them
  js = L.jointScene(d, d.nums, e, 'top', 'cut');
  const cutEdges = []; js.shapes.filter((s) => s.piece === 'rail').forEach((s) => s.faces.forEach((f) => { if (f.cut && f.axis === 2) cutEdges.push(...f.edges); }));
  const atShoulder = cutEdges.filter((g) => near(g[0][0], d.nums.stile_w) && near(g[1][0], d.nums.stile_w));
  ok(cutEdges.length > 0 && atShoulder.every((g) => !(g[0][1] > 75.5 + 1e-6 && g[1][1] < 78.875 - 1e-6) || false) && !atShoulder.some((g) => Math.min(g[0][1], g[1][1]) >= 75.5 - 1e-6 && Math.max(g[0][1], g[1][1]) <= 78.875 + 1e-6), 'cut in half: no line between the rail and its own tenon');
  // a through tenon opens on the stile's outer edge
  const thr = mk((x) => { x.through = true; });
  js = L.jointScene(thr, thr.nums, L.evaluate(thr, thr.nums), 'top', 'together');
  const outerT = []; js.shapes.filter((s) => s.piece === 'stile').forEach((s) => s.faces.forEach((f) => { if (f.axis === 0 && f.sign < 0) outerT.push(f); }));
  ok(js.shapes.some((s) => s.piece === 'rail' && s.tag === 'tenon' && near(s.mn[0], 0)) && outerT.length > 0, 'through tenon reaches the stile outer edge');
  // a loose tenon is its own piece; apart, it floats with 1″ either side
  const lz = mk((x) => { x.joints.top = 'loose'; });
  js = L.jointScene(lz, lz.nums, L.evaluate(lz, lz.nums), 'top', 'apart');
  const lp = js.shapes.filter((s) => s.piece === 'loose');
  ok(lp.length === 1 && near(lp[0].mn[0], 2) && near(lp[0].mx[0], 8) && near(js.meta.sIn, 1) && near(js.meta.rx0, 9) && js.meta.morts.length === 2, 'loose tenon floats between the stile (to 1) and the rail (from 9)');
  ok((L.hatchPath([[0, 0], [40, 0], [40, 40], [0, 40]], Math.PI / 4, 6).match(/M/g) || []).length >= 8, 'section hatching fills a square');
  const f = L.jointFacts(d, d.nums, e, 'top');
  ok(f.some((x) => /3 3\/8″ wide, 3″ long, 1\/2″ thick/.test(x.v)) && f.some((x) => x.k === 'Haunch' && /1 1\/8″ wide/.test(x.v)) && f.some((x) => x.k === 'End of the stile' && /1 1\/8″/.test(x.v)) && f.some((x) => x.k === 'If it isn’t pinned' && x.cls === 'bad'), 'facts: tenon, haunch, end of stile, unpinned: ' + f.map((x) => x.k + ': ' + x.v).join(' | '));
  const thin = mk((x) => { x.nums.tenon_t = 0.375; });
  const ft = L.jointFacts(thin, thin.nums, L.evaluate(thin, thin.nums), 'top');
  ok(ft.some((x) => x.k === 'Tenon thickness' && x.cls === 'bad') && ft.some((x) => x.k === 'Haunch and groove' && x.cls === 'bad'), 'thin tenon and a haunch thinner than the groove both warn');
  ok(L.describeChanges([{ key: 'a', name: 'Top rail', qty: 1, L: 38, W: 5, T: 1.75 }], [{ key: 'a', name: 'Top rail', qty: 1, L: 38.125, W: 5, T: 1.75 }])[0] === 'Top rail: 38 1/8″ long (was 38″)', 'describes a change in words');
}

// --- joint close-up: in the component ---
{
  const c2 = new L.Component({});
  const rv2 = () => { c2.anim = null; return c2.renderVals(); };
  let w = rv2();
  ok(!w.inJoint && w.notJoint && w.pins.length === 0, 'starts on the whole door');
  const rowOf = (vv, k) => vv.groups.flatMap((g) => g.rows).find((r) => r.key === k);
  ok(rowOf(w, 'tenon_len').canLook && rowOf(w, 'groove_d').canLook && !rowOf(w, 'width').canLook && /every rail/.test(w.groups[3].label), 'joint sizes have a magnifier; the group says every rail');
  rowOf(w, 'tenon_len').edit(); w = rv2();
  ok(w.inJoint && c2.state.joint.which === 'top' && c2.state.editing && c2.state.editing.key === 'tenon_len' && c2.state.editing.src === 'col', 'clicking tenon length types it and shows the top rail joint');
  c2.cancelEdit(); w = rv2();
  ok(w.faces.length > 40 && c2.state.jyaw === -32, 'joint renders ' + w.faces.length + ' faces, looking from the front left');
  const steps = w.labels.filter((l) => l.showStep).map((l) => l.key).sort().join(',');
  ok(steps === 'groove_d,groove_w,haunch:top,panel_t,tenon_len,tenon_t', 'six named steppers: ' + steps);
  ok(w.labels.filter((l) => l.showStep).every((l) => l.name && l.name.length > 4) && w.labels.find((l) => l.key === 'tenon_len').name === 'Tenon length, all rails', 'each stepper carries its name');
  ok(w.labels.find((l) => l.key === 'haunch:top').cls === 'follows' && w.labels.find((l) => l.key === 'haunch:top').f.s === '1 1/8', 'haunch 1 1/8 follows the rail');
  ok(w.labels.some((l) => l.key === 'stile_w' && l.showChip && !l.showStep), 'stile width shown without steppers');
  ok(w.labels.some((l) => l.cls === 'follows' && l.f.s === '11/32'), 'panel bearing shown as a white number, 11/32');
  ok(w.labels.every((l) => l.x - l.w / 2 >= 0 && l.x + l.w / 2 <= c2.state.stageW && l.y - l.h / 2 >= 56 && l.y + l.h / 2 <= c2.state.stageH), 'every label sits inside the stage');
  const rects = w.labels.map((l) => [l.x - l.w / 2, l.y - l.h / 2, l.x + l.w / 2, l.y + l.h / 2]);
  let clash = 0; for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) { const a = rects[i], bb = rects[j]; if (a[0] < bb[2] && bb[0] < a[2] && a[1] < bb[3] && bb[1] < a[3]) clash++; }
  ok(clash === 0, 'no two labels overlap (' + clash + ')');
  ok(w.card.hasFacts && w.card.compact && !w.card.full && w.card.joints.find((j) => j.pressed).key === 'mt' && w.card.showDepth && w.card.isBlind, 'joint card: compact choices, blind or through, facts');
  rowOf(w, 'tenon_len').enter(); w = rv2();
  ok(w.labels.find((l) => l.key === 'tenon_len').hotCls === 'hot', 'hovering the column lights its stepper');
  w.labels.find((l) => l.key === 'groove_w').enter(); w = rv2();
  ok(rowOf(w, 'groove_w').cls === 'hot', 'hovering a stepper lights its row');
  w.labels.find((l) => l.key === 'groove_w').leave(); w = rv2();
  w.labels.find((l) => l.key === 'tenon_len').inc(); w = rv2();
  ok(c2.state.doc.nums.tenon_len === 3.0625 && w.inJoint && w.rows.find((r) => r.key === 'railTop').Lf.s === '38 1/8' && w.hasChanged, '+ steps the tenon 1/16; top rail now 38 1/8; the change shows');
  w.labels.find((l) => l.key === 'tenon_len').dec(); w = rv2();
  ok(c2.state.doc.nums.tenon_len === 3, '− steps it back to 3');
  w.labels.find((l) => l.key === 'haunch:top').inc(); w = rv2();
  ok(near(c2.state.doc.haunch.top, 1.1875) && w.labels.find((l) => l.key === 'haunch:top').cls === 'yours' && w.card.canResetHaunch, 'stepping the haunch makes it yours (1 3/16)');
  w.resetHaunch(); w = rv2();
  ok(c2.state.doc.haunch.top === undefined && w.labels.find((l) => l.key === 'haunch:top').cls === 'follows', 'back to a quarter of the rail');
  w.labels.find((l) => l.key === 'groove_d').dec(); w = rv2(); w.labels.find((l) => l.key === 'groove_d').dec(); w = rv2();
  ok(c2.state.doc.nums.groove_d === 0.375 && w.labels.some((l) => l.cls === 'short' && !l.hasPre && l.f.s === '7/32') && w.card.facts.some((x) => x.cls === 'bad'), 'groove to 3/8: bearing 7/32 goes orange in the drawing and the facts');
  w.labels.find((l) => l.key === 'groove_d').inc(); w = rv2(); w.labels.find((l) => l.key === 'groove_d').inc(); w = rv2();
  w.labels.find((l) => l.key === 'panel_t').inc(); w = rv2();
  ok(!w.hasRefusal && c2.state.doc.nums.panel_t === 0.5625 && w.card.facts.some((x) => /Rabbeted on the front/.test(x.v)), 'panel 9/16 in a 1/2 groove: rabbeted, not refused');
  w.undo(); w = rv2();
  c2.startEdit('tenon_len', 'col'); c2.setState({ editDraft: '5' }); c2.commitEdit(); w = rv2();
  ok(w.hasRefusal && w.refusalHasFix && /through/.test(w.refusalFixLabel), 'a 5″ blind tenon is refused with a through fix');
  w.refusalFix(); w = rv2();
  ok(c2.state.doc.through && !w.hasRefusal && w.rows.find((r) => r.key === 'railTop').Lf.s === '42' && w.card.isThrough, 'through tenons: top rail 42');
  ok(!w.labels.some((l) => l.key === 'tenon_len') && w.labels.some((l) => l.cls === 'follows' && l.f.s === '5') && rowOf(w, 'tenon_t') && !rowOf(w, 'tenon_len'), 'through: tenon length follows the stile width');
  w.setBlind(); w = rv2();
  ok(!c2.state.doc.through && w.rows.find((r) => r.key === 'railTop').Lf.s === '38', 'back to blind: 38');
  w.jTogether(); w = rv2();
  ok(w.jIsTogether && w.dashes.length > 0, 'together: hidden tenon dashed (' + w.dashes.length + ' paths)');
  w.jCut(); w = rv2();
  ok(w.jIsCut && !w.labels.some((l) => l.key === 'groove_w' || l.key === 'panel_t' || l.key === 'tenon_t') && w.labels.some((l) => l.key === 'tenon_len'), 'cut in half: thickness sizes drop out, tenon stays');
  w.viewFront(); w = rv2();
  ok(w.isFront && c2.state.jpitch === 0 && c2.state.pitch === 14, 'front view turns the joint, not the door');
  w.jApart(); w.viewCorner(); w = rv2();
  ok(w.dashes.length > 0, 'apart: the hidden mortise is dashed');
  w.nextJoint(); w = rv2();
  ok(c2.state.joint.which === 'bottom' && /double/i.test(w.card.joints.find((j) => j.pressed).label), 'next joint: bottom rail, double tenons');
  w.nextJoint(); w = rv2();
  ok(c2.state.joint.which === 'mid' && /every middle rail/i.test(w.card.sub) && !w.labels.some((l) => /haunch/.test(l.key || '')), 'next joint: middle rail, no haunch');
  w.nextJoint(); w = rv2();
  ok(c2.state.joint.which === 'top', 'next joint wraps to the top rail');
  rowOf(w, 'groove_w').edit(); w = rv2();
  ok(c2.state.editing && c2.state.editing.key === 'groove_w' && w.inJoint, 'inside the joint, the column chip types the number');
  c2.cancelEdit(); w = rv2();
  w.card.joints.find((j) => j.key === 'stub').pick(); w = rv2();
  ok(w.inJoint && c2.state.doc.joints.top === 'stub' && !w.labels.some((l) => l.key === 'tenon_len'), 'stub chosen in the joint: no tenon length to step');
  w.card.joints.find((j) => j.key === 'loose').pick(); w = rv2();
  ok(c2.state.doc.joints.top === 'loose' && w.labels.some((l) => l.key === 'tenon_len') && w.rows.some((r) => r.key === 'loose-top'), 'loose tenon in the joint: its own cut-list row');
  w.undo(); w = rv2(); w.undo(); w = rv2();
  w.onAppKey({ key: 'Escape' }); w = rv2();
  ok(!w.inJoint && w.labels.length === 3, 'Escape goes back to the whole door');
  c2.pickPart('railBottom'); w = rv2();
  ok(w.pins.length === 2 && w.card.canJoint, 'bottom rail picked: two joint buttons on the drawing');
  w.pins[1].open(); w = rv2();
  ok(w.inJoint && c2.state.joint.which === 'bottom', 'joint button opens the bottom rail joint');
  w.rows.find((r) => r.key === 'panels').pick(); w = rv2();
  ok(!w.inJoint && w.card.isPanel, 'picking a cut-list row leaves the joint');
  rowOf(w, 'groove_d').look(); w = rv2();
  ok(w.inJoint && !c2.state.editing, 'the magnifier opens the joint without typing');
  c2.closeJoint(); w = rv2();
  c2.pickPart('railTop'); w = rv2();
  w.card.joints.find((j) => j.key === 'twin').pick(); w = rv2();
  ok(w.inJoint && c2.state.joint.which === 'top' && c2.state.doc.joints.top === 'twin', 'choosing a joint on the rail card opens it');
  w.hwTypes[0].down({ button: 0, clientX: 0, clientY: 0, pointerId: 1, currentTarget: { setPointerCapture() {} } }); w = rv2();
  ok(!w.inJoint, 'reaching for hardware goes back to the whole door');
  w.openShelf(); w = rv2(); w.shelf[1].use(); w = rv2();
  rowOf(w, 'groove_d').look(); w = rv2();
  const bl = w.labels.find((l) => l.cls === 'follows' || l.cls === 'short');
  ok(w.inJoint && bl && !L.jointScene(c2.state.doc, c2.state.doc.nums, L.evaluate(c2.state.doc, c2.state.doc.nums), 'top', 'apart').meta.pi.horiz, 'shaker joint: vertical grain, bearing on the stile side ' + (bl && bl.f.s));
  w.shelf[2].use(); w = rv2();
  ok(!w.inJoint && c2.state.joint === null && w.tabs.length === 3, 'slab door opens as a third door, the joint closes');
}
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
