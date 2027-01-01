/*
  ─────────────────────────────────────────────────────────────
  INNER SANCTUM — "Team Spring Break"
  Self-contained: reads window.SITE.sanctum (in data.js) and the
  matching entries in window.SITE.artists, then draws its own
  section above the Artists index. Load it after app.js:
    <script src="sanctum.js" defer></script>
  To add a member: add { name, note } to SITE.sanctum.members in data.js.
  ─────────────────────────────────────────────────────────────
*/
(() => {
  "use strict";
  const SITE = window.SITE || {};
  const S = SITE.sanctum;
  if (!S || !Array.isArray(S.members) || !S.members.length) return;

  const $ = (sel, root = document) => root.querySelector(sel);
  const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : null);
  const note = (s) => (s && !/^\s*todo\s*$/i.test(s) ? s : "");
  const pad = (n) => String(n).padStart(2, "0");

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  // ── Generative "flyer" art: ink, hot pink, signal red ──────
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  function rng(seed) {
    let a = hash(String(seed));
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const NS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  let clipN = 0;
  function flyer(name) {
    const r = rng("sb:" + name);
    const W = 400, H = 500, INK = "#0b0b0b", PINK = "#ff2d95", RED = "#e10600", PAPER = "#f4f1ea";
    const root = sv("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
    const id = `sbclip${++clipN}`;
    const defs = sv("defs"), cp = sv("clipPath", { id });
    cp.append(sv("rect", { width: W, height: H }));
    defs.append(cp);
    root.append(defs);
    const g = sv("g", { "clip-path": `url(#${id})` });
    root.append(g);
    g.append(sv("rect", { width: W, height: H, fill: INK }));
    const style = hash(name) % 3;
    if (style === 0) {
      // sunset stripes behind a balaclava-like disc with eye slits
      for (let i = 0; i < 9; i++)
        g.append(sv("rect", { x: 0, y: H * 0.35 + i * 18, width: W, height: 9, fill: i % 2 ? PINK : RED, opacity: 0.9 - i * 0.08 }));
      const cx = W * (0.35 + r() * 0.3), cy = H * (0.38 + r() * 0.1);
      g.append(sv("circle", { cx, cy, r: 120, fill: PINK }));
      g.append(sv("rect", { x: cx - 70, y: cy - 22, width: 52, height: 18, rx: 9, fill: INK }));
      g.append(sv("rect", { x: cx + 18, y: cy - 22, width: 52, height: 18, rx: 9, fill: INK }));
      g.append(sv("rect", { x: cx - 30, y: cy + 38, width: 60, height: 16, rx: 8, fill: INK }));
    } else if (style === 1) {
      // halftone burst in pink with a red bar
      const fx = W * (0.25 + r() * 0.5), fy = H * (0.25 + r() * 0.5);
      for (let y = 8; y < H; y += 16)
        for (let x = 8; x < W; x += 16) {
          const d = Math.hypot(x - fx, y - fy);
          const rad = Math.max(0, 1 - d / (240 + r() * 40)) * 9;
          if (rad > 0.7) g.append(sv("circle", { cx: x, cy: y, r: rad.toFixed(2), fill: PINK }));
        }
      g.append(sv("rect", { x: 0, y: H * (0.72 + r() * 0.12), width: W, height: 22, fill: RED }));
    } else {
      // giant cropped initial, tagged over with a spray line
      const t = sv("text", {
        x: -40 - r() * 50, y: H + 60, fill: PINK,
        "font-family": "Archivo, Helvetica, Arial, sans-serif", "font-weight": 900, "font-size": 640,
        style: "font-stretch:62%",
      });
      t.textContent = name.trim().charAt(0).toUpperCase();
      g.append(t);
      let d = `M ${20 + r() * 40} ${80 + r() * 60}`;
      for (let i = 0; i < 6; i++) d += ` Q ${60 + r() * 300} ${40 + r() * 420} ${60 + r() * 320} ${60 + r() * 400}`;
      g.append(sv("path", { d, fill: "none", stroke: PAPER, "stroke-width": 7, "stroke-linecap": "round", opacity: 0.85 }));
      g.append(sv("circle", { cx: W * (0.6 + r() * 0.3), cy: H * (0.12 + r() * 0.15), r: 26, fill: RED }));
    }
    return root;
  }

  // ── Styles (scoped to #sanctum) ───────────────────────────
  const css = `
  #sanctum{--sb-ink:#0b0b0b;--sb-paper:#f4f1ea;--sb-pink:#ff2d95;--sb-red:var(--signal,#e10600);
    background:var(--sb-ink);color:var(--sb-paper);padding:clamp(48px,8vw,120px) 0;margin:0;position:relative;overflow:hidden}
  #sanctum .sb-wrap{width:min(1400px,92vw);margin:0 auto}
  #sanctum .sb-kicker{font:600 12px/1 Archivo,Helvetica,Arial,sans-serif;letter-spacing:.28em;text-transform:uppercase;color:var(--sb-pink)}
  #sanctum h2{font-family:Archivo,Helvetica,Arial,sans-serif;font-weight:900;font-stretch:62%;text-transform:uppercase;
    font-size:clamp(56px,12vw,200px);line-height:.82;margin:.18em 0 .12em;color:var(--sb-paper)}
  #sanctum h2 em{font-family:"Instrument Serif",Georgia,serif;font-style:italic;font-weight:400;text-transform:none;color:var(--sb-pink);font-stretch:100%}
  #sanctum h2 sup{font-size:.18em;vertical-align:top;color:var(--sb-pink);margin-left:.15em}
  #sanctum .sb-intro{max-width:62ch;font-size:clamp(16px,1.5vw,20px);line-height:1.45;opacity:.9;margin:0 0 clamp(28px,4vw,56px)}
  #sanctum .sb-tape{position:absolute;right:-60px;top:38px;transform:rotate(8deg);background:var(--sb-pink);color:var(--sb-ink);
    font:900 13px/1 Archivo,Helvetica,Arial,sans-serif;letter-spacing:.3em;padding:10px 90px;text-transform:uppercase}
  #sanctum .sb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:clamp(16px,2vw,28px);list-style:none;margin:0;padding:0}
  #sanctum .sb-card{border-top:2px solid var(--sb-pink);padding-top:12px;display:flex;flex-direction:column;gap:10px}
  #sanctum .sb-card svg{width:100%;height:auto;display:block;transition:transform .35s ease, filter .35s ease}
  #sanctum .sb-card:hover svg{transform:scale(1.02) rotate(-.6deg);filter:saturate(1.3)}
  #sanctum .sb-no{font:700 12px/1 Archivo,Helvetica,Arial,sans-serif;color:var(--sb-pink);letter-spacing:.12em}
  #sanctum .sb-name{font-family:Archivo,Helvetica,Arial,sans-serif;font-weight:900;font-stretch:75%;text-transform:uppercase;font-size:clamp(24px,2.4vw,34px);line-height:.95;margin:0}
  #sanctum .sb-meta{font-size:13px;opacity:.65}
  #sanctum .sb-note{font-size:15px;line-height:1.45;margin:0}
  #sanctum .sb-link{color:var(--sb-pink);text-decoration:none;font-weight:700;font-size:13px;letter-spacing:.06em}
  #sanctum .sb-link:hover{text-decoration:underline}
  #sanctum .sb-foot{margin-top:clamp(28px,4vw,48px);font-size:12px;letter-spacing:.2em;text-transform:uppercase;opacity:.5}
  @media (max-width:1024px){
    /* keep the tape clear of the kicker */
    #sanctum{padding-top:104px}
    #sanctum .sb-tape{top:22px;right:-40px;transform:rotate(5deg);font-size:11px;padding:8px 60px}
  }
  @media (max-width:640px){
    /* the extra "00" link: tighten the top bar so it stays on screen;
       on the narrowest phones the links scroll sideways inside the bar */
    .bar{gap:10px}
    .bar nav{gap:9px;min-width:0;overflow-x:auto;scrollbar-width:none}
    .bar nav::-webkit-scrollbar{display:none}
    .bar nav a{white-space:nowrap;letter-spacing:0;font-size:10px}
    .bar-btn{flex-shrink:0;padding-left:8px;padding-right:8px}
  }
  `;
  document.head.append(el("style", { id: "sanctum-style", text: css }));

  // ── Build the section ─────────────────────────────────────
  const byName = new Map((SITE.artists || []).map((a) => [fold(a.name), a]));
  const members = S.members.map((m) => ({ ...(byName.get(fold(m.name)) || { name: m.name }), sanctumNote: m.note }));
  const title = S.name || "Team Spring Break";

  const card = (a, i) => {
    const link = safeUrl(a.link);
    return el("li", { class: "sb-card" },
      el("span", { class: "sb-no", text: `SB—${pad(i + 1)}` }),
      flyer(a.name),
      el("h3", { class: "sb-name", text: a.name }),
      el("div", { class: "sb-meta", text: [a.medium, a.era].filter(Boolean).join(" · ") }),
      el("p", { class: "sb-note", text: note(a.sanctumNote) || note(a.why) || "" }),
      link && el("a", { class: "sb-link", href: link, target: "_blank", rel: "noopener", text: "See the work ↗" }),
    );
  };

  const section = el("section", { id: "sanctum", "aria-labelledby": "sanctum-h" },
    el("div", { class: "sb-tape", "aria-hidden": "true", text: S.tape || "Spring break forever" }),
    el("div", { class: "sb-wrap" },
      el("div", { class: "sb-kicker", text: `00 — ${S.subtitle || "Inner Sanctum"}` }),
      el("h2", { id: "sanctum-h" }, title.replace(/\s+\S+$/, " "), el("em", { text: title.split(/\s+/).pop() }), el("sup", { text: pad(members.length) })),
      S.intro && el("p", { class: "sb-intro", text: S.intro }),
      el("ol", { class: "sb-grid" }, members.map(card)),
      S.footer && el("div", { class: "sb-foot", text: S.footer }),
    ),
  );

  const artists = document.getElementById("artists");
  if (artists) artists.parentNode.insertBefore(section, artists);
  else document.body.append(section);

  // ── Navigation: add "00" links next to the existing ones ──
  const addLink = (anchorToArtists, make) => {
    if (!anchorToArtists) return;
    const container = anchorToArtists.closest("li") || anchorToArtists;
    const node = make();
    container.parentNode.insertBefore(node, container);
  };
  [...document.querySelectorAll('nav a[href="#artists"]')].filter((a) => !a.closest("li")).forEach((a) =>
    addLink(a, () => el("a", { href: "#sanctum" }, el("span", { text: "00" }), " Sanctum")));
  document.querySelectorAll('li > a[href="#artists"]').forEach((a) =>
    addLink(a, () => el("li", {}, el("a", { href: "#sanctum" },
      el("span", { class: "n", text: "00" }), el("span", { class: "t", text: title })))));
})();
