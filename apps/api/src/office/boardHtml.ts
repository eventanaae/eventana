// The office TV page (owner, 30 Nov). Kept as a TS string so the build ships it.
export const BOARD_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Eventana · Office Board</title>
<style>
:root{--pink:#F06CA8;--lilac:#B9A7F2;--ink:#2B2340;--soft:#FFF6FB;--ok:#2FB37A;--warn:#F29B38}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:linear-gradient(135deg,#FFF0F7,#EFEAFF);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);overflow:hidden}
header{display:flex;justify-content:space-between;align-items:center;padding:2.2vh 3vw 0}
.brand{font-weight:900;font-size:3.4vh;letter-spacing:.06em;background:linear-gradient(90deg,var(--pink),#8E7BEA);-webkit-background-clip:text;color:transparent}
.clock{font-size:3vh;font-weight:700;opacity:.8}
.dots{display:flex;gap:.8vw}.dots i{width:1.1vh;height:1.1vh;border-radius:50%;background:#d9cfee}.dots i.on{background:var(--pink)}
.slide{position:absolute;inset:10vh 3vw 4vh;opacity:0;transition:opacity .8s}.slide.on{opacity:1}
h1{font-size:5.4vh;margin:0 0 2.4vh}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:1.6vh 1.6vw}
.card{background:#fff;border-radius:2vh;padding:1.8vh 1.6vw;box-shadow:0 .6vh 2vh rgba(120,80,160,.10);display:flex;gap:1.4vw;align-items:center}
.card.hot{border:.4vh solid var(--pink)}
.date{min-width:9vw;text-align:center;font-weight:800;font-size:2.6vh;color:var(--pink)}
.date small{display:block;font-size:1.8vh;color:#8a7fa6;font-weight:700}
.t{font-size:2.8vh;font-weight:800}.s{font-size:2vh;color:#6d6488;margin-top:.4vh}
.tag{display:inline-block;padding:.3vh .8vw;border-radius:99px;font-size:1.8vh;font-weight:700;margin-right:.5vw}
.ok{background:#E3F7EE;color:var(--ok)}.warn{background:#FFF0DF;color:#C96F0B}
.list{font-size:2.8vh;line-height:1.6}.list div{background:#fff;border-radius:1.6vh;padding:1.2vh 1.4vw;margin-bottom:1.1vh}
.stars{display:grid;grid-template-columns:repeat(3,1fr);gap:2vh 2vw}
.star{background:#fff;border-radius:2.4vh;padding:2.6vh 1.6vw;text-align:center}
.star .n{font-size:4vh;font-weight:900}.star .big{font-size:6vh}.star .m{font-size:2.2vh;color:#6d6488}
.quote{background:#fff;border-radius:2.4vh;padding:2.6vh 2vw;font-size:3vh;margin-bottom:2vh}
.quote b{color:var(--pink)}
.bar{height:6vh;background:#fff;border-radius:99px;overflow:hidden;margin:3vh 0}
.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--pink),#8E7BEA);border-radius:99px}
.huge{font-size:12vh;font-weight:900;line-height:1}.muted{color:#8a7fa6;font-size:2.6vh}
.two{display:grid;grid-template-columns:1fr 1fr;gap:3vw}
.empty{font-size:3vh;color:#8a7fa6}
</style></head><body>
<header><div class="brand">EVENTANA · TEAM BOARD</div><div class="dots" id="dots"></div><div class="clock" id="clock"></div></header>
<section class="slide" id="s0"></section><section class="slide" id="s1"></section><section class="slide" id="s2"></section>
<section class="slide" id="s3"></section><section class="slide" id="s4"></section>
<script>
const KEY = location.pathname.split('/').filter(Boolean).pop();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let D = null, cur = 0;
function render() {
  if (!D) return;
  const p = D.parties;
  document.getElementById('s0').innerHTML = '<h1>🎉 Parties this week</h1>' + (p.length ? '<div class="grid">' + p.map((e) =>
    \`<div class="card \${e.today || e.tomorrow ? 'hot' : ''}"><div class="date">\${esc(e.day)}<small>\${e.today ? 'TODAY' : e.tomorrow ? 'TOMORROW' : esc(e.time || '')}</small></div>
     <div><div class="t">\${esc(e.theme)}</div><div class="s">\${esc(e.emirate || '')}\${e.time && (e.today || e.tomorrow) ? ' · ' + esc(e.time) : ''}\${e.kids ? ' · ' + e.kids + ' kids' : ''}</div>
     <div style="margin-top:.8vh"><span class="tag \${e.crew ? 'ok' : 'warn'}">\${e.crew ? '👥 ' + esc(e.crew_names || e.crew + ' crew') : '⚠️ No crew yet'}</span>
     <span class="tag \${e.designs_open ? 'warn' : 'ok'}">\${e.designs_open ? '✏️ ' + e.designs_open + (e.designs_open === 1 ? ' design to do' : ' designs to do') : '✅ Designs ready'}</span></div></div></div>\`).join('') + '</div>'
    : '<div class="empty">No parties in the next 7 days.</div>');
  document.getElementById('s1').innerHTML = '<h1>✅ Today\\'s work</h1><div class="two"><div><div class="muted">Prep due today & tomorrow</div><div class="list">' +
    (D.prep.length ? D.prep.map((t) => \`<div>• \${esc(t.title)} <span class="muted">(\${esc(t.theme)}, \${esc(t.day)})</span></div>\`).join('') : '<div>All prep done 👏</div>') +
    '</div></div><div><div class="muted">Missing items' + (new Date().getDay() === 2 ? ' · 🛒 Shopping day!' : '') + '</div><div class="list">' +
    (D.missing.length ? D.missing.map((m) => \`<div>• \${esc(m.item)} ×\${m.quantity}\${m.who ? ' <span class="muted">→ ' + esc(m.who) + '</span>' : ''}\${m.status === 'ordered' ? ' <span class="tag ok">ordered</span>' : ''}</div>\`).join('') : '<div>Nothing missing 🎉</div>') + '</div></div></div>';
  const star = (list, title) => '<h1>' + title + '</h1>' + (list.length ? '<div class="stars">' + list.map((s, i) =>
    \`<div class="star"><div class="big">\${['🥇', '🥈', '🥉', '⭐', '⭐', '⭐'][i]}</div><div class="n">\${esc(s.name)}</div>
     <div class="m">\${s.parties} parties\${s.ratings ? ' · ' + s.stars + '★ from ' + s.ratings + (s.ratings === 1 ? ' family' : ' families') : ''}</div></div>\`).join('') + '</div>' : '<div class="empty">The stars will show here soon.</div>');
  document.getElementById('s2').innerHTML = star(D.starsWeek, '🏆 Stars of the week') +
    (D.tipsWeek.length ? '<div class="muted" style="margin-top:3vh">💝 Tips this week: ' + D.tipsWeek.map((t) => esc(t.name)).join(', ') + '</div>' : '');
  document.getElementById('s3').innerHTML = '<h1>⭐ What families say</h1>' + (D.love.length ? D.love.map((r) =>
    \`<div class="quote">\${'⭐'.repeat(r.stars)}<br>“\${esc(String(r.feedback).slice(0, 220))}”<br><span class="muted"><b>\${esc(r.theme)}</b> · \${esc(r.emirate || '')}</span></div>\`).join('') : '<div class="empty">New reviews will show here.</div>');
  const m = D.month, pct = Math.min(100, Math.round(100 * m.booked / m.goal));
  document.getElementById('s4').innerHTML = \`<h1>🎯 This month</h1><div class="two"><div><div class="huge">\${m.booked}<span class="muted" style="font-size:5vh"> / \${m.goal}</span></div>
    <div class="muted">parties booked this month · goal \${m.goal}</div><div class="bar"><i style="width:\${pct}%"></i></div>
    <div class="muted">\${m.done} done so far · \${Math.max(0, m.goal - m.booked)} more to reach the goal 💪</div></div>
    <div>\${star(D.starsMonth.slice(0, 3), '🏅 Stars of the month')}\${D.birthdays.length ? '<div class="quote">🎂 Birthdays: ' + D.birthdays.map((b) => '<b>' + esc(b.name) + '</b> ' + esc(b.day)).join(', ') + '</div>' : ''}</div></div>\`;
}
function show(i) { document.querySelectorAll('.slide').forEach((s, k) => s.classList.toggle('on', k === i));
  document.getElementById('dots').innerHTML = [0, 1, 2, 3, 4].map((k) => \`<i class="\${k === i ? 'on' : ''}"></i>\`).join(''); }
async function load() { try { const r = await fetch(\`/board/\${KEY}/data\`); if (r.ok) { D = await r.json(); render(); } } catch {} }
function tick() { document.getElementById('clock').textContent = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
load(); setInterval(load, 60000);
// Pick up any new version of the board by itself (owner: «الابديت اول باول»).
setTimeout(() => location.reload(), 3600000);
// Keep the screen awake where the browser allows it.
try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch {} tick(); setInterval(tick, 10000); show(0);
setInterval(() => { cur = (cur + 1) % 5; show(cur); }, 20000);
</script></body></html>
`;
