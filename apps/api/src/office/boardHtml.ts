// The office TV page (owner, 30 Nov; redesigned 1 Dec). Kept as a TS string so the build ships it.
// Five slides that rotate by themselves; data refreshes every minute; no money anywhere.
import { createHash } from 'node:crypto';
const RAW = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Eventana · Office Board</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Quicksand:wght@500;600;700&display=swap" rel="stylesheet">
<style>
:root{--card:rgba(255,255,255,.07);--line:rgba(255,255,255,.12);--ink:#FFF7FC;--dim:#BFB2DA;
--pink:#FF79B4;--pink2:#B9A2FF;--pinkSoft:rgba(255,121,180,.16);--mint:#5BE3A8;--mintSoft:rgba(91,227,168,.16);--amber:#FFB54D;--amberSoft:rgba(255,181,77,.16);--red:#FF6B7A;--redSoft:rgba(255,107,122,.18);--lilac:#B9A2FF}
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;color:var(--ink);
font-family:Quicksand,Nunito,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:600;
background:radial-gradient(1200px 700px at 85% -10%,rgba(255,121,180,.28),transparent 60%),radial-gradient(1000px 700px at -10% 110%,rgba(185,162,255,.25),transparent 60%),linear-gradient(160deg,#1B1330,#2A1B47)}
h1,h2,.brand,.f{font-family:Fredoka,Nunito,system-ui,sans-serif}
header{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;padding:2.6vh 3.2vw}
.brand{font-weight:700;font-size:3.2vh;letter-spacing:.08em}
.brand b{background:linear-gradient(90deg,var(--pink),var(--lilac));-webkit-background-clip:text;background-clip:text;color:transparent}
.clock{text-align:right}.clock .t{font-family:Fredoka,sans-serif;font-size:4.4vh;font-weight:600;line-height:1}.clock .d{font-size:2vh;color:var(--dim);font-weight:700}
.slide{position:absolute;inset:11vh 3.2vw 6vh;opacity:0;transform:translateY(1.5vh);transition:opacity .9s,transform .9s}
.slide.on{opacity:1;transform:none}
h1{font-size:5.6vh;font-weight:700;margin:0 0 2.6vh;display:flex;align-items:center;gap:1.2vw}
h1 .sub{font-family:Nunito,sans-serif;font-size:2.4vh;color:var(--dim);font-weight:700;margin-left:auto}
.card{background:var(--card);border:1px solid var(--line);border-radius:2.6vh;backdrop-filter:blur(6px)}
.chip{display:inline-flex;align-items:center;gap:.4vw;padding:.5vh 1vw;border-radius:99px;font-size:1.9vh;font-weight:800;white-space:nowrap}
.c-ok{background:var(--mintSoft);color:var(--mint)}.c-warn{background:var(--amberSoft);color:var(--amber)}
.c-red{background:var(--redSoft);color:var(--red)}.c-dim{background:var(--pinkSoft);color:var(--pink)}
.empty{font-size:3.2vh;color:var(--dim);padding:6vh 0;text-align:center}
/* parties */
.pw{display:grid;grid-template-columns:1fr 1.35fr;gap:1.6vw;height:calc(100% - 9vh)}
.hero{display:flex;flex-direction:column;gap:1.6vh;min-height:0}
.hero .card{padding:2.4vh 1.8vw;flex:1;display:flex;flex-direction:column;justify-content:center;position:relative;overflow:hidden;min-height:0}
.hero .card{background:linear-gradient(135deg,rgba(255,121,180,.24),rgba(185,162,255,.12));border-color:rgba(255,121,180,.35)}
.when{font-family:Fredoka,sans-serif;font-weight:700;font-size:2.2vh;letter-spacing:.1em;color:var(--pink)}
.hero .th{font-family:Fredoka,sans-serif;font-size:5vh;font-weight:700;line-height:1.05;margin:.4vh 0 .4vh}
.hero .meta{font-size:2.3vh;color:var(--dim);font-weight:700;margin-bottom:1vh}
.row{display:flex;flex-wrap:wrap;gap:.6vw}
.list{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(3,1fr);gap:1.4vh 1vw;min-height:0;position:relative}
.item{display:flex;flex-direction:column;padding:1.6vh 1.2vw;min-width:0;overflow:hidden}
.when2{font-family:Fredoka,sans-serif;font-weight:700;font-size:1.9vh;letter-spacing:.08em;color:var(--pink)}
.pk3{font-size:2vh;font-weight:800;color:var(--ink)}.ex3{font-size:1.75vh;font-weight:700;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.item .dd{font-family:Fredoka,sans-serif;text-align:center;line-height:1.05}
.item .dd b{display:block;font-size:4vh;font-weight:700}.item .dd span{font-size:1.8vh;color:var(--pink);font-weight:700;letter-spacing:.1em}
.item .th{font-size:2.7vh;font-weight:800;margin:.2vh 0 0}.item .meta{font-size:1.8vh;color:var(--dim);font-weight:700;margin:0 0 .5vh}
.pk{font-size:2.2vh;font-weight:800;color:var(--ink);margin:.2vh 0 .3vh}.ex{font-size:1.9vh;font-weight:700;color:var(--dim);margin-bottom:.8vh;line-height:1.35}
.hero .pk{font-size:2.6vh;margin-bottom:.4vh}.hero .ex{font-size:2.1vh;margin-bottom:1vh}
.item .th,.item .meta{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.item>div{min-width:0}
/* Owner, 11 Dec (TV photo: lines on top of each other): rows never shrink into each other; only the note gives way. */
.item>div{flex-shrink:0}.item .nt1{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;-webkit-line-clamp:unset}
.item .row{flex-wrap:nowrap;min-width:0}.item .row .chip{font-size:1.7vh;padding:.4vh .8vw}.item .row .chip:first-child{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;display:block}.item .row .chip:last-child{flex:none}
.hero .card{justify-content:safe center}.hero .card>div{flex-shrink:0}.hero .nt{flex-shrink:1;min-height:0;max-height:calc(2.7em + 1.6vh);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.pk2{font-size:2.1vh;font-weight:800;color:var(--pink);margin-left:.6vw}
/* */.morep{position:absolute;right:0;bottom:-3.4vh;font-size:2vh;color:var(--dim);font-weight:800;text-align:center}
.nt{font-size:2.1vh;font-weight:700;color:var(--amber);background:var(--amberSoft);border-radius:1.4vh;padding:.8vh 1vw;margin:0 0 1vh;line-height:1.35}
.nt1{font-size:1.8vh;font-weight:700;color:var(--amber);margin:.4vh 0 .6vh;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.eta{color:var(--mint);font-weight:800}.eta.no{color:var(--amber)}
/* team today */
.team{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:1fr;gap:1.8vh 1.4vw;height:calc(100% - 9vh)}
.person{padding:2vh 1.4vw;display:flex;flex-direction:column;overflow:hidden}
.ph{display:flex;align-items:center;gap:1vw;margin-bottom:1.4vh}
.av{width:6vh;height:6vh;border-radius:50%;display:grid;place-items:center;font-family:Fredoka,sans-serif;font-weight:700;font-size:3vh;color:#fff;flex:none}
.pn{font-family:Fredoka,sans-serif;font-size:3.2vh;font-weight:700;line-height:1}.pr{font-size:1.7vh;color:var(--dim);font-weight:700}
.ph .chip{margin-left:auto}
.todo{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.9vh}
.todo li{display:flex;gap:.7vw;align-items:baseline;font-size:2.1vh;font-weight:700;line-height:1.3;min-width:0}
.todo li div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.todo li i{flex:none;width:1.3vh;height:1.3vh;border-radius:50%;border:.3vh solid var(--lilac);transform:translateY(.15vh)}
.todo li.late i{border-color:var(--red);background:var(--red)}
.todo li small{color:var(--dim);font-weight:700;font-size:1.7vh;white-space:nowrap}
.allgood{margin:auto;text-align:center;font-size:2.6vh;color:var(--mint);font-weight:800}
.more{margin-top:auto;padding-top:.8vh;font-size:1.8vh;color:var(--dim);font-weight:800}
/* stars */
.sw{display:grid;grid-template-columns:1.35fr 1fr;gap:2.4vw;height:calc(100% - 9vh)}
.podium{display:grid;grid-template-columns:1.15fr 1fr 1fr;align-items:end;gap:1.4vw;height:100%}
.pod{padding:3vh 1vw 2.6vh;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:flex-end}
.pod .medal{font-size:7vh;line-height:1}.pod .nm{font-family:Fredoka,sans-serif;font-size:4.2vh;font-weight:700;margin:.8vh 0 .2vh}
.pod .pts{font-family:Fredoka,sans-serif;font-size:6vh;font-weight:700;color:var(--pink);line-height:1}
.pod .pl{font-size:1.8vh;color:var(--dim);font-weight:800;letter-spacing:.12em}
.pod .why{font-size:1.9vh;color:var(--dim);font-weight:700;margin-top:1.2vh}
.p1{height:100%}.p2{height:82%}.p3{height:70%}
.side{padding:2.6vh 1.8vw;display:flex;flex-direction:column}
.side h2{font-size:3.2vh;margin:0 0 1.6vh;font-weight:700}
.rank{display:flex;align-items:center;gap:1vw;padding:1.3vh 0;border-bottom:1px solid var(--line);font-size:2.6vh;font-weight:800}
.rank:last-child{border:0}.rank .n{width:3.4vh;color:var(--dim)}.rank .p{margin-left:auto;font-family:Fredoka,sans-serif;color:var(--pink)}
.note{font-size:1.8vh;color:var(--dim);font-weight:700;margin-top:auto;padding-top:1.4vh}
/* families */
.fam{display:grid;grid-template-columns:repeat(3,1fr);gap:2vh 1.6vw}
.q{padding:3vh 1.8vw;display:flex;flex-direction:column;gap:1.4vh;min-height:30vh}
.q .st{font-size:3.4vh;letter-spacing:.2vw}.q .tx{font-size:2.8vh;font-weight:700;line-height:1.35}
.q .tx.big{font-family:Fredoka,sans-serif;font-size:3.6vh}
.q .who{font-size:2.3vh;font-weight:700;color:var(--dim);line-height:1.5}.q .who b{color:var(--ink)}
.q .crew{font-size:2.3vh;font-weight:800;color:var(--mint)}
.q .by{margin-top:auto;display:flex;align-items:center;gap:.8vw;font-size:2vh;color:var(--dim);font-weight:800}
/* performance */
.pf{display:grid;grid-template-columns:1fr 1.25fr;gap:2vw;height:calc(100% - 9vh)}
.pf .stack .side{flex:1}.side h2 small,.fh small{font-family:Quicksand,sans-serif;font-size:1.9vh;color:var(--dim);font-weight:700;margin-left:.6vw}
.wk{display:flex;align-items:center;gap:1vw;padding:1.1vh 0;border-bottom:1px solid var(--line)}.wk:last-child{border:0}
.wk .md{font-size:4.4vh}.wk .wn{font-family:Fredoka,sans-serif;font-size:3vh;font-weight:700}.wk .wy{font-size:1.8vh;color:var(--dim);font-weight:700}
.wk .wp{margin-left:auto;font-family:Fredoka,sans-serif;font-size:4.4vh;font-weight:700;color:var(--pink)}.wk .wp small{font-size:2vh}
.famcol{display:flex;flex-direction:column}.fh{font-size:3.2vh;margin:0 0 1.6vh;font-weight:700}
.pf .fam{grid-template-columns:1fr 1fr;grid-auto-rows:1fr;flex:1}.pf .q{min-height:0;padding:2.4vh 1.6vw;gap:1vh}
/* month */
.mw{display:grid;grid-template-columns:1.2fr 1fr;gap:2.4vw;height:calc(100% - 9vh)}
.goal{padding:4vh 2.6vw;display:flex;flex-direction:column;justify-content:center}
.huge{font-family:Fredoka,sans-serif;font-size:15vh;font-weight:700;line-height:.95}.huge span{font-size:6vh;color:var(--dim)}
.bar{height:4.4vh;background:var(--pinkSoft);border-radius:99px;overflow:hidden;margin:3vh 0 2vh}
.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--pink2),var(--pink));border-radius:99px;transition:width 1.2s}
.big2{font-size:2.8vh;font-weight:800;color:var(--dim)}
.stack{display:flex;flex-direction:column;gap:2vh}.stack .card{padding:2.4vh 1.8vw}
.stack h2{font-size:3vh;margin:0 0 1.2vh;font-weight:700}
.mi{display:flex;justify-content:space-between;gap:1vw;font-size:2.2vh;font-weight:700;padding:.6vh 0}
.mi span{color:var(--dim)}
footer{position:absolute;left:3.2vw;right:3.2vw;bottom:2.2vh;display:flex;align-items:center;gap:1vw}
.dots{display:flex;gap:.6vw}.dots i{width:1vh;height:1vh;border-radius:99px;background:rgba(255,255,255,.2);transition:all .4s}.dots i.on{width:4vh;background:var(--pink)}
.bday{position:fixed;left:50%;top:2vh;transform:translateX(-50%);z-index:5;display:flex;align-items:center;gap:1vw;background:#2A1B47;border:.3vh solid var(--pink);
border-radius:99px;padding:1vh 2vw 1vh 1.2vw;box-shadow:0 .8vh 3vh rgba(233,79,156,.22);animation:bob 3s ease-in-out infinite}
.bday .e{font-size:4.4vh;line-height:1}.bday .n{font-family:Fredoka,sans-serif;font-size:3vh;font-weight:700;color:var(--pink);line-height:1.1}.bday .s{font-size:1.7vh;color:var(--dim);font-weight:700}
@keyframes bob{0%,100%{transform:translateX(-50%) translateY(0)}50%{transform:translateX(-50%) translateY(-.6vh)}}
.off{display:flex;align-items:center;gap:.8vw;flex-wrap:wrap;font-size:2vh;font-weight:700;color:var(--dim)}
.person.isoff{opacity:.55}
.upd{margin-left:auto;font-size:1.7vh;color:var(--dim);font-weight:700}
</style></head><body>
<header><div class="brand"><b>EVENTANA</b> · TEAM BOARD</div><div class="clock"><div class="t" id="ct"></div><div class="d" id="cd"></div></div></header>
<section class="slide" id="s0"></section><section class="slide" id="s1"></section><section class="slide" id="s2"></section>

<div id="bday"></div><footer><div class="dots" id="dots"></div><div class="off" id="off"></div><div class="upd" id="upd"></div></footer>
<script>
const VER = '__BOARD_VERSION__';
const KEY = location.pathname.split('/').filter(Boolean).pop();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const COLORS = ['#F06CA8', '#5BCFC5', '#F7C948', '#B48CE0', '#7CB8F0', '#F49A7A'];
const LABEL = { ready: 'ready to start', waiting_design: 'waiting for design', in_progress: 'in progress', issue: 'issue' };
let D = null, cur = 0;
const crewChip = (e) => e.crew ? '<span class="chip c-ok">👥 ' + esc(e.crew_names || e.crew + ' crew') + '</span>' : '<span class="chip c-warn">⚠️ No crew yet</span>';
const designChip = (e) => e.designs_open ? '<span class="chip c-warn">✏️ ' + e.designs_open + (e.designs_open === 1 ? ' design' : ' designs') + ' to do</span>' : '<span class="chip c-ok">✅ Designs ready</span>';
const order = (e, max) => { const x = (e.extras || []).slice(); if (Number(e.extra_hours) > 0) x.push('+' + e.extra_hours + 'h extra');
  const more = x.length > max ? ' +' + (x.length - max) + ' more' : '';
  return (e.pkg ? '<div class="pk">📦 ' + esc(e.pkg) + '</div>' : '') + (x.length ? '<div class="ex">➕ ' + x.slice(0, max).map(esc).join(' · ') + more + '</div>' : '') +
    (!e.pkg && !x.length ? '<div class="ex">📦 Order not set yet</div>' : ''); };
// Owner, 1 Dec: 12-hour times everywhere ("6:00 PM"), never 24-hour.
const t12 = (t) => { const m = /^(\\d{1,2}):(\\d{2})/.exec(String(t || '')); if (!m) return String(t || ''); let h = Number(m[1]); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m[2] + ' ' + ap; };
const etaTxt = (e) => e.eta ? ' · <span class="eta">🚐 ~' + (e.eta.min >= 60 ? Math.floor(e.eta.min / 60) + 'h ' + (e.eta.min % 60) + 'm' : e.eta.min + ' min') + ' (' + e.eta.km + ' km)</span>'
  : (e.has_location === false ? ' · <span class="eta no">📍 no location yet</span>' : '');
function parties() {
  const p = D.parties;
  if (!p.length) return '<h1>🎉 Parties this week</h1><div class="empty">No parties in the next 7 days.</div>';
  const hot = p.filter((e) => e.today || e.tomorrow).slice(0, 2), restAll = p.filter((e) => !hot.includes(e)), rest = restAll.slice(0, 6);
  const heroCard = (e) => '<div class="card"><div class="when">' + (e.today ? 'TODAY' : 'TOMORROW') + ' · ' + esc(String(e.day).toUpperCase()) + (e.time ? ' · ' + esc(t12(e.time)) : '') + '</div>' +
    '<div class="th">' + esc(e.theme) + '</div><div class="meta">📍 ' + esc(e.emirate || '') + (e.kids ? ' · ' + e.kids + ' kids' : '') + etaTxt(e) + '</div>' +
    order(e, 6) +
    (e.note ? '<div class="nt">📝 ' + esc(String(e.note).replace(/\\s*\\n\\s*/g, ' · ').slice(0, 220)) + '</div>' : '') +
    '<div class="row">' + crewChip(e) + designChip(e) + '</div></div>';
  const item = (e) => {
    const x = [...(e.extras || []), ...(Number(e.extra_hours) > 0 ? ['+' + e.extra_hours + 'h extra'] : [])];
    return '<div class="card item"><div class="when2">' + esc(String(e.day).toUpperCase()) + (e.time ? ' · ' + esc(t12(e.time)) : '') + '</div>' +
      '<div class="th">' + esc(e.theme) + '</div><div class="meta">📍 ' + esc(e.emirate || '') + etaTxt(e) + '</div>' +
      '<div class="pk3">' + (e.pkg ? '📦 ' + esc(String(e.pkg).replace(/ Package$/i, '')) : (x.length ? '' : '📦 Order not set yet')) + '</div>' +
      (x.length ? '<div class="ex3">➕ ' + esc(x.join(' · ')) + '</div>' : '') +
      (e.note ? '<div class="nt1">📝 ' + esc(String(e.note).replace(/\\s*\\n\\s*/g, ' · ')) + '</div>' : '') +
      '<div class="row" style="margin-top:auto">' + crewChip(e) + designChip(e) + '</div></div>'; };
  return '<h1>🎉 Parties this week<span class="sub">' + p.length + ' in the next 7 days' + (restAll.length > 6 ? ' · ' + (restAll.length - 6) + ' more not shown' : '') + '</span></h1><div class="pw"><div class="hero">' +
    (hot.length ? hot.map(heroCard).join('') : '<div class="card"><div class="when">TODAY</div><div class="th">No party today</div><div class="meta">Perfect day to get ahead on prep 💪</div></div>') +
    '</div><div class="list">' + (rest.length ? rest.map(item).join('') + '' : '<div class="empty">Nothing else this week.</div>') + '</div></div>';
}
function team() {
  const people = D.people || [];
  const offSet = new Set((D.offToday || []).map((o) => o.name));
  const box = (x, i) => { const todo = x.todo || [], show = todo.slice(0, 5), N = 5, isOff = offSet.has(x.name);
    return '<div class="card person' + (isOff ? ' isoff' : '') + '"><div class="ph"><div class="av" style="background:' + COLORS[i % COLORS.length] + '">' + esc(String(x.name)[0] || '') + '</div>' +
      '<div><div class="pn">' + esc(x.name) + '</div><div class="pr">' + esc(x.role || '') + '</div></div>' +
      (isOff ? '<span class="chip c-dim">🌴 Off today</span>' : x.done_today ? '<span class="chip c-ok">✅ ' + x.done_today + ' done</span>' : '') + '</div>' +
      (show.length ? '<ul class="todo">' + show.map((t) => '<li class="' + (t.late ? 'late' : '') + '"><i></i><div>' + esc(t.title) +
        ' <small>· ' + esc(t.theme) + ' ' + esc(t.day) + (t.late ? ' · overdue' : '') + (LABEL[t.status] && !t.late ? ' · ' + LABEL[t.status] : '') + '</small></div></li>').join('') + '</ul>'
        : '<div class="allgood">All done for today 🎉</div>') +
      (todo.length > 5 ? '<div class="more">+ ' + (todo.length - 5) + ' more</div>' : '') + '</div>'; };
  const miss = D.missing || [];
  const missBox = '<div class="card person"><div class="ph"><div class="av" style="background:rgba(255,181,77,.25)">🛒</div><div><div class="pn">Missing items</div><div class="pr">' +
    (new Date().getDay() === 2 ? 'Tuesday = shopping day!' : 'to buy or order') + '</div></div></div>' +
    (miss.length ? '<ul class="todo">' + miss.slice(0, 6).map((m) => '<li><i></i><div>' + esc(m.item) + ' ×' + m.quantity + (m.status === 'ordered' ? ' <small>· ordered ✓</small>' : '') + '</div></li>').join('') + '</ul>'
      : '<div class="allgood">Nothing missing 🎉</div>') + '</div>';
  return '<h1>✅ Today\\'s work<span class="sub">tick it in Ops and it updates here</span></h1><div class="team">' + people.slice(0, 5).map(box).join('') + missBox + '</div>';
}
function perf() {
  // Owner, 1 Dec: stars and family feedback are both "performance" — one page.
  const w = D.starsWeek || [], m = D.starsMonth || [], l = (D.love || []).slice(0, 4);
  const medal = ['🥇', '🥈', '🥉'];
  const why = (s) => [s.parties ? s.parties + (s.parties === 1 ? ' party' : ' parties') + ' = ' + s.parties * 20 : '', s.five ? s.five + ' × 5★ = ' + s.five * 40 : '', s.glam ? s.glam + ' Glam = ' + s.glam * 40 : ''].filter(Boolean).join(' · ');
  const week = '<div class="card side"><h2>🏆 Stars of the week <small>last 7 days</small></h2>' +
    (w.length ? w.slice(0, 3).map((s, i) => '<div class="wk"><span class="md">' + medal[i] + '</span><div><div class="wn">' + esc(s.name) + '</div><div class="wy">' + why(s) + '</div></div><span class="wp">' + s.points + '<small> pts</small></span></div>').join('')
      : '<div class="empty">Points from this week\\'s parties will show here.</div>') + '</div>';
  const month = '<div class="card side"><h2>🏅 Stars of ' + esc(D.starsMonthLabel || 'the month') + '</h2>' +
    (m.length ? m.slice(0, 4).map((s, i) => '<div class="rank"><span class="n">' + (i + 1) + '</span>' + esc(s.name) + '<span class="p">' + s.points + ' pts</span></div>').join('') : '<div class="empty">Soon ✨</div>') +
    '<div class="note">💝 Tips this month: ' + (D.tipsMonth && D.tipsMonth.length ? D.tipsMonth.map((t) => esc(t.name) + ' ×' + t.tips).join(' · ') : 'none yet, go get them! 💪') + '</div></div>';
  const fam = '<div class="famcol"><h2 class="fh">💖 What families say <small>last 10 days</small></h2>' + (l.length ? '<div class="fam">' + l.map((r) => '<div class="card q"><div class="st">' + '⭐'.repeat(r.stars) + '</div>' +
    (r.feedback ? '<div class="tx">“' + esc(String(r.feedback).slice(0, 140)) + '”</div>' : '') +
    '<div class="who">' + (r.theme ? '<b>' + esc(r.theme) + '</b>' + (r.emirate ? ' · ' + esc(r.emirate) : '') : '') + (r.day ? '<br>📅 ' + esc(r.day) : '') + '</div>' +
    (r.crew ? '<div class="crew">👥 ' + esc(r.crew) + '</div>' : '') + (r.src === 'google' ? '<div class="by"><span class="chip c-dim">Google</span></div>' : '') + '</div>').join('') + '</div>'
    : '<div class="card empty">New reviews will show here.</div>') + '</div>';
  return '<h1>📈 Performance<span class="sub">by points · 20 per party · 40 per 5★ · 40 per Glam Doll</span></h1><div class="pf"><div class="stack">' + week + month + '</div>' + fam + '</div>';
}
// Owner, 1 Dec: only the parties page for now (today's work and performance are paused, not deleted).
const SLIDES = [parties], SECS = [60];
function render() { if (!D) return; SLIDES.forEach((f, i) => { try { document.getElementById('s' + i).innerHTML = f(); } catch (e) {} });
  const bd = (D.birthdays || []).filter((b) => b.today);
  document.getElementById('bday').innerHTML = bd.length ? '<div class="bday"><div class="e">🎂</div><div><div class="n">Happy Birthday ' + bd.map((b) => esc(b.name)).join(' & ') + '! 🎉</div><div class="s">from all of Eventana 💖</div></div></div>' : '';
  const off = D.offToday || [];
  document.getElementById('off').innerHTML = off.length ? '<span>🌴 Off today: ' + off.map((o) => '<b style="color:var(--ink)">' + esc(o.name) + '</b>' + (o.why === 'leave' ? ' (leave)' : '')).join(', ') + '</span>' : '';
  document.getElementById('upd').textContent = 'Updated ' + new Date(D.at).toLocaleTimeString('en-US', { timeZone: 'Asia/Dubai', hour: 'numeric', minute: '2-digit', hour12: true }); }
function show(i) { document.querySelectorAll('.slide').forEach((s, k) => s.classList.toggle('on', k === i));
  document.getElementById('dots').innerHTML = SLIDES.length < 2 ? '' : SLIDES.map((_, k) => '<i class="' + (k === i ? 'on' : '') + '"></i>').join(''); }
function next() { show(cur); setTimeout(() => { cur = (cur + 1) % SLIDES.length; next(); }, SECS[cur] * 1000); }
async function load() { try { const r = await fetch('/board/' + KEY + '/data', { cache: 'no-store' }); if (r.ok) { D = await r.json(); if (D.v && D.v !== VER) { location.reload(); return; } render(); } } catch (e) {} }
function tick() { const n = new Date(), o = { timeZone: 'Asia/Dubai' };
  document.getElementById('ct').textContent = n.toLocaleTimeString('en-US', { ...o, hour: 'numeric', minute: '2-digit', hour12: true });
  document.getElementById('cd').textContent = n.toLocaleDateString('en-GB', { ...o, weekday: 'long', day: 'numeric', month: 'long' }); }
load(); setInterval(load, 60000);
// Pick up any new version of the board by itself (owner: «الابديت اول باول»).
setTimeout(() => location.reload(), 3600000);
// Keep the screen awake where the browser allows it.
try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {}
tick(); setInterval(tick, 10000); next();
</script></body></html>
`;
// Every change to this page gets a new version; open TVs see it in /data and reload themselves.
export const BOARD_VERSION = createHash('sha256').update(RAW).digest('hex').slice(0, 12);
export const BOARD_HTML = RAW.replace('__BOARD_VERSION__', BOARD_VERSION);
