/*!
 * Festive Seasonal Theme (v2) - self-contained, no dependencies
 *
 *   Christmas theme : from now until 31 Dec 2026, 23:59:59
 *   New Year theme  : 1 Jan 2027 00:00:00 until 7 Jan 2027, 23:59:59
 *   After 7 Jan     : the script does nothing (site returns to normal)
 *
 * - Pop-up greeting on every full page load / visit
 * - Pine garland with moderate twinkling lights, hanging ornaments,
 *   wreath + snowy trees (Christmas) or balloons + fireworks (New Year)
 * - The brand logo wears a Santa hat (Christmas) or a party hat (New Year)
 * - Decorations never block clicks (pointer-events: none)
 *
 * Testing: add ?theme=christmas, ?theme=newyear or ?theme=off to any URL.
 */
(function () {
  "use strict";
  if (window.__festiveSeasonalLoaded) return;
  window.__festiveSeasonalLoaded = true;

  /* ------------------------------------------------------------------ */
  /* 1. CONFIG - the only part that should ever need editing             */
  /* ------------------------------------------------------------------ */
  var CONFIG = {
    brand: "",                 // e.g. "The Strand Brand" -> "Merry Christmas from The Strand Brand"
    christmas: {
      start: new Date(2026, 11, 1, 0, 0, 0),
      end:   new Date(2026, 11, 31, 23, 59, 59)
    },
    newYear: {
      start: new Date(2027, 0, 1, 0, 0, 0),
      end:   new Date(2027, 0, 7, 23, 59, 59)
    },
    popup: {
      showOnEveryVisit: true,
      buttonLink: ""           // "" = button just closes the pop-up; or e.g. "/shop"
    },
    logo: {
      hat: true,               // Santa hat (Christmas) / party hat (New Year) on the logo
      selector: ""             // optional CSS selector of the logo, e.g. "header .site-logo img"
                               // leave "" to auto-detect
    },
    lights: true,              // garland + lights along the top
    decorations: true,         // ornaments, wreath, trees / balloons, fireworks
    snow: true,                // falling snow (Christmas) / confetti (New Year)
    messages: {
      christmas: {
        kicker: "Ho ho ho!",
        title: "Merry Christmas",
        body: "Wishing you a cozy, joyful and sparkling Christmas. Thank you for being part of our family this year.",
        button: "Start Shopping"
      },
      newYear: {
        kicker: "Cheers to 2027",
        title: "Happy New Year!",
        body: "Thank you for an amazing year. Here's to new beginnings, fresh looks and a fabulous 2027 for you and your loved ones.",
        button: "Start Shopping"
      }
    }
  };

  /* ------------------------------------------------------------------ */
  /* 2. Which theme is active?                                           */
  /* ------------------------------------------------------------------ */
  function activeTheme(now) {
    var q = "";
    try { q = new URLSearchParams(window.location.search).get("theme") || ""; } catch (e) {}
    if (q === "christmas") return "christmas";
    if (q === "newyear") return "newyear";
    if (q === "off") return null;
    if (now >= CONFIG.christmas.start && now <= CONFIG.christmas.end) return "christmas";
    if (now >= CONFIG.newYear.start && now <= CONFIG.newYear.end) return "newyear";
    return null;
  }
  var theme = activeTheme(new Date());
  if (!theme) return;
  var isXmas = theme === "christmas";

  /* ------------------------------------------------------------------ */
  /* 3. Styles                                                           */
  /* ------------------------------------------------------------------ */
  var CSS = [
    ".xm-layer{position:fixed;inset:0;pointer-events:none;z-index:2147482980;overflow:hidden}",
    ".xm-garland{position:fixed;top:70px;left:0;right:0;height:64px;pointer-events:none;z-index:2147482990;overflow:hidden}",
    ".xm-bulb{position:absolute;width:6px;height:10px;border-radius:50% 50% 55% 55%;opacity:.8;animation:xm-glow 3.6s ease-in-out infinite}",
    ".xm-bulb::before{content:'';position:absolute;top:-3px;left:1px;width:4px;height:4px;background:#46504a;border-radius:1px}",
    "@keyframes xm-glow{0%,100%{opacity:.5;filter:brightness(.9)}50%{opacity:.95;filter:brightness(1.2)}}",

    ".xm-hang{position:fixed;top:0;pointer-events:none;z-index:2147482985;transform-origin:50% 0;animation:xm-swing 5s ease-in-out infinite}",
    "@keyframes xm-swing{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(3deg)}}",
    ".xm-hang svg{display:block}",

    ".xm-corner{position:fixed;pointer-events:none;z-index:2147482985}",
    ".xm-ground{position:fixed;left:0;right:0;bottom:0;height:16px;pointer-events:none;z-index:2147482984;background-repeat:repeat-x;background-position:bottom}",

    ".xm-flake{position:absolute;top:-12px;border-radius:50%;background:#fff;box-shadow:0 0 4px rgba(90,130,180,.55);opacity:.85;animation:xm-fall linear infinite}",
    ".xm-conf{position:absolute;top:-14px;border-radius:2px;opacity:.85;animation:xm-fall linear infinite}",
    "@keyframes xm-fall{0%{transform:translate3d(0,-5vh,0) rotate(0)}100%{transform:translate3d(var(--dx,30px),108vh,0) rotate(360deg)}}",

    ".xm-burst{position:fixed;pointer-events:none;z-index:2147482982;animation:xm-pop 4.5s ease-in-out infinite;opacity:0}",
    "@keyframes xm-pop{0%{opacity:0;transform:scale(.4)}25%{opacity:.85}60%{opacity:.5;transform:scale(1)}100%{opacity:0;transform:scale(1.12)}}",

    ".xm-hat{position:fixed;pointer-events:none;z-index:2147482995;opacity:0;transition:opacity .3s ease;filter:drop-shadow(0 2px 2px rgba(0,0,0,.28));will-change:transform}",
    ".xm-hat svg{display:block;width:100%;height:auto}",

    /* popup */
    ".xm-overlay{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(40,8,14,.6);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);z-index:2147483600;opacity:0;transition:opacity .35s ease;font-family:'Trebuchet MS','Segoe UI',system-ui,-apple-system,sans-serif}",
    ".xm-overlay.xm-ny{background:rgba(18,8,32,.72)}",
    ".xm-overlay.xm-show{opacity:1}",
    ".xm-card{position:relative;width:100%;max-width:410px;text-align:center;padding:48px 28px 28px;border-radius:20px;overflow:hidden;color:#4a1d22;background:#fff8ec;box-shadow:0 22px 55px rgba(0,0,0,.4);transform:translateY(-22px) rotate(-1.5deg) scale(.95);transition:transform .5s cubic-bezier(.2,.9,.3,1.25)}",
    ".xm-show .xm-card{transform:none}",
    ".xm-card::before{content:'';position:absolute;top:0;left:0;right:0;height:12px;background:repeating-linear-gradient(-45deg,#b3202f 0 10px,#fff 10px 20px)}",
    ".xm-ny .xm-card{background:#1d1030;color:#efe7f7}",
    ".xm-ny .xm-card::before{background:linear-gradient(90deg,#c9ccd6,#f0b9b4,#c9ccd6,#f0b9b4)}",
    ".xm-icon{width:74px;height:74px;margin:-8px auto 8px;display:block}",
    ".xm-kicker{margin:0 0 4px;font-size:13px;letter-spacing:.24em;text-transform:uppercase;color:#b3202f;font-weight:700}",
    ".xm-ny .xm-kicker{color:#f0b9b4}",
    ".xm-title{margin:0 0 10px;font-size:30px;line-height:1.15;font-weight:800;color:#8f1d2a;font-family:Georgia,'Times New Roman',serif}",
    ".xm-ny .xm-title{color:#fff}",
    ".xm-body{margin:0 0 22px;font-size:15.5px;line-height:1.6;color:#5d3a3d}",
    ".xm-ny .xm-body{color:#d9cfe6}",
    ".xm-btn{display:inline-block;cursor:pointer;border:0;border-radius:999px;padding:13px 32px;font-size:15px;font-weight:700;letter-spacing:.04em;text-decoration:none;color:#fff;background:linear-gradient(135deg,#cf2b3c,#9e1a29);box-shadow:0 6px 16px rgba(179,32,47,.38);font-family:inherit}",
    ".xm-ny .xm-btn{color:#2a1440;background:linear-gradient(135deg,#f6d3cf,#d7a0a0);box-shadow:0 6px 16px rgba(240,185,180,.3)}",
    ".xm-btn:hover{filter:brightness(1.07)}",
    ".xm-btn:focus-visible,.xm-x:focus-visible{outline:3px solid #2f7a58;outline-offset:3px}",
    ".xm-ny .xm-btn:focus-visible,.xm-ny .xm-x:focus-visible{outline-color:#fff}",
    ".xm-x{position:absolute;top:18px;right:12px;width:34px;height:34px;border-radius:50%;border:0;cursor:pointer;font-size:22px;line-height:1;color:#8f1d2a;background:rgba(179,32,47,.1)}",
    ".xm-x:hover{background:rgba(179,32,47,.2)}",
    ".xm-ny .xm-x{color:#efe7f7;background:rgba(255,255,255,.12)}",
    ".xm-cf{position:absolute;inset:0;pointer-events:none;overflow:hidden}",
    ".xm-dot{position:absolute;top:-10px;width:6px;height:10px;border-radius:2px;opacity:.85;animation:xm-fall linear infinite}",

    "@media (max-width:640px){.xm-hang{display:none}.xm-title{font-size:26px}.xm-garland{height:52px}}",
    "@media (prefers-reduced-motion:reduce){.xm-bulb,.xm-hang,.xm-burst,.xm-flake,.xm-conf,.xm-dot{animation:none!important}.xm-flake,.xm-conf{display:none}.xm-burst{opacity:.6}.xm-card,.xm-overlay{transition:none!important}}"
  ].join("\n");

  /* ------------------------------------------------------------------ */
  /* 4. SVG art                                                          */
  /* ------------------------------------------------------------------ */
  var NS = 'xmlns="http://www.w3.org/2000/svg"';

  function garlandTile() {
    var base, accent, berry, knot;
    if (isXmas) { base = "#1d4d3a"; accent = "#33805c"; berry = "#b3202f"; knot = "#b3202f"; }
    else { base = "#b7bbc8"; accent = "#ffffff"; berry = "#e7a8a8"; knot = "#e7a8a8"; }
    var path = "M-4 4 Q80 38 164 4";
    return '<svg ' + NS + ' width="160" height="40" viewBox="0 0 160 40">' +
      '<path d="' + path + '" fill="none" stroke="' + base + '" stroke-width="10" stroke-linecap="round"/>' +
      '<path d="' + path + '" fill="none" stroke="' + accent + '" stroke-width="4" stroke-dasharray="2 5"/>' +
      '<circle cx="20" cy="11.4" r="3" fill="' + berry + '"/><circle cx="60" cy="19.9" r="3" fill="' + berry + '"/>' +
      '<circle cx="100" cy="19.9" r="3" fill="' + berry + '"/><circle cx="140" cy="11.4" r="3" fill="' + berry + '"/>' +
      '<circle cx="0" cy="5" r="6" fill="' + knot + '"/><circle cx="160" cy="5" r="6" fill="' + knot + '"/>' +
      "</svg>";
  }

  function baubleSVG(c1, c2, size) {
    return '<svg ' + NS + ' width="' + size + '" height="' + (size * 1.9) + '" viewBox="0 0 30 57" aria-hidden="true">' +
      '<line x1="15" y1="0" x2="15" y2="28" stroke="#9aa39d" stroke-width="1"/>' +
      '<rect x="11.5" y="26" width="7" height="5" rx="1.5" fill="#d9b765"/>' +
      '<circle cx="15" cy="42" r="12.5" fill="' + c1 + '"/>' +
      '<path d="M5 42a10 10 0 0 1 20 0" fill="none" stroke="' + c2 + '" stroke-width="3" opacity=".7"/>' +
      '<ellipse cx="10.5" cy="37" rx="3" ry="4.5" fill="#fff" opacity=".35" transform="rotate(-25 10.5 37)"/>' +
      "</svg>";
  }

  function treeSVG(w) {
    return '<svg ' + NS + ' width="' + w + '" height="' + (w * 1.35) + '" viewBox="0 0 80 108" aria-hidden="true">' +
      '<rect x="35" y="90" width="10" height="16" rx="2" fill="#6b4a2f"/>' +
      '<path d="M40 6 L62 44 H18 Z" fill="#1d4d3a"/><path d="M40 28 L68 72 H12 Z" fill="#256444"/><path d="M40 52 L74 94 H6 Z" fill="#2d7a53"/>' +
      '<path d="M40 6 L47 18 Q40 22 33 18 Z" fill="#fff"/><path d="M40 28 L50 44 Q40 49 30 44 Z" fill="#fff"/><path d="M40 52 L53 70 Q40 76 27 70 Z" fill="#fff"/>' +
      '<circle cx="30" cy="62" r="2.4" fill="#e9433d"/><circle cx="52" cy="58" r="2.4" fill="#ffd98a"/>' +
      '<circle cx="24" cy="82" r="2.4" fill="#ffd98a"/><circle cx="46" cy="80" r="2.4" fill="#e9433d"/><circle cx="60" cy="86" r="2.4" fill="#fff2c9"/>' +
      '<path d="M40 -2 l2 4 4.4.6-3.2 3.1.8 4.3-4-2.1-4 2.1.8-4.3-3.2-3.1 4.4-.6z" fill="#f3dfa7" transform="translate(0 2)"/>' +
      "</svg>";
  }

  function wreathSVG(w) {
    var s = "", i, a, x, y, greens = ["#1d4d3a", "#2d7a53", "#256444", "#38875e"];
    for (i = 0; i < 24; i++) {
      a = (i / 24) * Math.PI * 2; x = 50 + Math.cos(a) * 32; y = 50 + Math.sin(a) * 32;
      s += '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="5" ry="12" fill="' + greens[i % 4] +
        '" transform="rotate(' + ((a * 180) / Math.PI + 90 + 28).toFixed(1) + " " + x.toFixed(1) + " " + y.toFixed(1) + ')"/>';
    }
    for (i = 0; i < 8; i++) {
      a = (i / 8) * Math.PI * 2 + 0.2;
      s += '<circle cx="' + (50 + Math.cos(a) * 32).toFixed(1) + '" cy="' + (50 + Math.sin(a) * 32).toFixed(1) + '" r="3.2" fill="#b3202f"/>';
    }
    s += '<path d="M50 82 L38 98 L47 88Z M50 82 L62 98 L53 88Z" fill="#9e1a29"/>' +
      '<path d="M50 84 C38 72 28 82 40 88 C45 90 49 87 50 84Z M50 84 C62 72 72 82 60 88 C55 90 51 87 50 84Z" fill="#cf2b3c"/>' +
      '<circle cx="50" cy="84" r="4" fill="#8f1d2a"/>';
    return '<svg ' + NS + ' width="' + w + '" height="' + w + '" viewBox="0 0 100 100" aria-hidden="true">' + s + "</svg>";
  }

  function balloonSVG(c, w) {
    return '<svg ' + NS + ' width="' + w + '" height="' + (w * 2.5) + '" viewBox="0 0 40 100" aria-hidden="true">' +
      '<path d="M20 62 Q14 80 22 98" fill="none" stroke="#c9ccd6" stroke-width="1"/>' +
      '<ellipse cx="20" cy="30" rx="17" ry="22" fill="' + c + '"/>' +
      '<path d="M20 52 l-4 7 h8z" fill="' + c + '"/>' +
      '<ellipse cx="13" cy="21" rx="4" ry="7" fill="#fff" opacity=".35" transform="rotate(-20 13 21)"/>' +
      "</svg>";
  }

  function burstSVG(c1, c2, size) {
    var s = "", i, a;
    for (i = 0; i < 14; i++) {
      a = (i / 14) * Math.PI * 2;
      var x1 = 50 + Math.cos(a) * 12, y1 = 50 + Math.sin(a) * 12, x2 = 50 + Math.cos(a) * 38, y2 = 50 + Math.sin(a) * 38;
      s += '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
        '" stroke="' + (i % 2 ? c1 : c2) + '" stroke-width="2.4" stroke-linecap="round"/>';
      s += '<circle cx="' + (50 + Math.cos(a) * 45).toFixed(1) + '" cy="' + (50 + Math.sin(a) * 45).toFixed(1) + '" r="2" fill="' + c2 + '"/>';
    }
    return '<svg ' + NS + ' width="' + size + '" height="' + size + '" viewBox="0 0 100 100" aria-hidden="true">' + s + "</svg>";
  }

  function santaHatSVG() {
    return '<svg ' + NS + ' viewBox="0 0 110 100" aria-hidden="true">' +
      '<path d="M14 70 C16 36 40 12 72 16 C86 18 94 28 98 42 C92 40 88 42 90 52 C92 60 96 66 98 72 Z" fill="#d12a3a"/>' +
      '<path d="M24 66 C28 42 44 24 66 22 C52 34 44 50 44 70 Z" fill="#a31b29" opacity=".55"/>' +
      '<rect x="4" y="62" width="104" height="22" rx="11" fill="#fff"/>' +
      '<rect x="4" y="62" width="104" height="22" rx="11" fill="none" stroke="#e9eef2" stroke-width="1.5"/>' +
      '<circle cx="98" cy="46" r="10" fill="#fff"/><circle cx="98" cy="46" r="10" fill="none" stroke="#e9eef2" stroke-width="1.5"/>' +
      "</svg>";
  }

  function partyHatSVG() {
    return '<svg ' + NS + ' viewBox="0 0 90 100" aria-hidden="true">' +
      '<path d="M45 6 L82 88 H8 Z" fill="#3a2366"/>' +
      '<path d="M45 6 L58 36 H32 Z" fill="#f0b9b4"/>' +
      '<path d="M26 52 L64 52 L70 66 L20 66 Z" fill="#f0b9b4"/>' +
      '<path d="M14 76 L76 76 L82 88 L8 88 Z" fill="#c9ccd6"/>' +
      '<circle cx="45" cy="9" r="8" fill="#fff"/><circle cx="45" cy="9" r="8" fill="none" stroke="#c9ccd6" stroke-width="1.5"/>' +
      '<path d="M40 44 l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z" fill="#fff" transform="translate(7 -2) scale(.9)"/>' +
      "</svg>";
  }

  function giftIconSVG() {
    return '<svg ' + NS + ' class="xm-icon" viewBox="0 0 80 80" aria-hidden="true">' +
      '<rect x="12" y="34" width="56" height="38" rx="4" fill="#cf2b3c"/>' +
      '<rect x="8" y="26" width="64" height="14" rx="4" fill="#b3202f"/>' +
      '<rect x="36" y="26" width="8" height="46" fill="#f3dfa7"/>' +
      '<path d="M40 26 C28 6 14 14 26 24 Z M40 26 C52 6 66 14 54 24 Z" fill="#f3dfa7"/>' +
      '<circle cx="40" cy="25" r="4" fill="#d9b765"/>' +
      "</svg>";
  }

  function clockIconSVG() {
    return '<svg ' + NS + ' class="xm-icon" viewBox="0 0 80 80" aria-hidden="true">' +
      '<circle cx="40" cy="40" r="32" fill="none" stroke="#f0b9b4" stroke-width="4"/>' +
      '<circle cx="40" cy="40" r="26" fill="#2b1a45"/>' +
      '<g stroke="#c9ccd6" stroke-width="3" stroke-linecap="round"><line x1="40" y1="18" x2="40" y2="24"/><line x1="62" y1="40" x2="56" y2="40"/><line x1="40" y1="62" x2="40" y2="56"/><line x1="18" y1="40" x2="24" y2="40"/></g>' +
      '<line x1="40" y1="40" x2="40" y2="24" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>' +
      '<line x1="40" y1="40" x2="40" y2="28" stroke="#f0b9b4" stroke-width="3" stroke-linecap="round" transform="rotate(8 40 40)"/>' +
      '<circle cx="40" cy="40" r="3" fill="#f0b9b4"/>' +
      "</svg>";
  }

  function groundSVG() {
    return '<svg ' + NS + ' width="120" height="16" viewBox="0 0 120 16"><path d="M0 16 V9 Q15 1 30 8 T60 8 T90 8 T120 9 V16Z" fill="#fff"/><path d="M0 9 Q15 1 30 8 T60 8 T90 8 T120 9" fill="none" stroke="#d8e6f2" stroke-width="1.5"/></svg>';
  }

  function dataUrl(svg) { return 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")'; }

  /* ------------------------------------------------------------------ */
  /* 5. Build helpers                                                    */
  /* ------------------------------------------------------------------ */
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function isMobile() { return window.innerWidth < 640; }

  function buildGarland(root) {
    var mobile = isMobile();
    var tw = mobile ? 110 : 160, k = tw / 160;
    var g = el("div", "xm-garland");
    g.style.backgroundImage = dataUrl(garlandTile());
    g.style.backgroundRepeat = "repeat-x";
    g.style.backgroundSize = tw + "px " + (40 * k) + "px";
    g.style.backgroundPosition = "0 0";
    var colors = isXmas
      ? ["#ffd98a", "#ff8f8f", "#fff2c9", "#9be3b4", "#ffd98a"]
      : ["#f6d3cf", "#c9d2ff", "#ffffff", "#f0b9b4", "#d6c8ff"];
    var tiles = Math.ceil(window.innerWidth / tw) + 1, n = 0, t, i;
    var pos = [[40, 16.8], [80, 21], [120, 16.8]];
    for (t = 0; t < tiles; t++) {
      for (i = 0; i < 3; i++) {
        var b = el("span", "xm-bulb"), c = colors[n % colors.length];
        b.style.left = ((t * 160 + pos[i][0]) * k - 3) + "px";
        b.style.top = ((pos[i][1] + 3) * k) + "px";
        b.style.background = c;
        b.style.boxShadow = "0 0 6px 1px " + c;
        b.style.animationDelay = ((n * 0.53) % 3.6).toFixed(2) + "s";
        g.appendChild(b); n++;
      }
    }
    root.appendChild(g);
  }

  function hang(root, left, right, svg, delay, len) {
    var h = el("div", "xm-hang", svg);
    if (left != null) h.style.left = left;
    if (right != null) h.style.right = right;
    h.style.top = (len || 20) + "px";
    h.style.animationDelay = delay + "s";
    root.appendChild(h);
  }

  function corner(root, css, svg) {
    var c = el("div", "xm-corner", svg);
    for (var k in css) c.style[k] = css[k];
    root.appendChild(c);
  }

  function buildDecorations(root) {
    var mobile = isMobile();
    if (isXmas) {
      hang(root, "30%", null, baubleSVG("#b3202f", "#f3dfa7", 24), 0, 20);
      hang(root, null, "30%", baubleSVG("#2d7a53", "#fff2c9", 24), 0.9, 20);
      // bottom-left: wreath leaning on a trio of snowy trees
      corner(root, { left: "4px", bottom: "10px" }, wreathSVG(mobile ? 50 : 78));
      corner(root, { left: (mobile ? 46 : 70) + "px", bottom: "8px" }, treeSVG(mobile ? 44 : 66));
      if (!mobile) {
        corner(root, { left: "122px", bottom: "8px" }, treeSVG(46));
        corner(root, { left: "160px", bottom: "8px", opacity: ".92" }, treeSVG(34));
      }
      var gr = el("div", "xm-ground");
      gr.style.backgroundImage = dataUrl(groundSVG());
      gr.style.backgroundSize = "120px 16px";
      root.appendChild(gr);
    } else {
      hang(root, "30%", null, baubleSVG("#c9ccd6", "#ffffff", 24), 0, 20);
      hang(root, null, "30%", baubleSVG("#e7a8a8", "#ffffff", 24), 1, 20);
      var b1 = el("div", "xm-burst", burstSVG("#f0b9b4", "#d6c8ff", mobile ? 70 : 110));
      b1.style.left = "14%"; b1.style.top = "70px";
      var b2 = el("div", "xm-burst", burstSVG("#c9d2ff", "#f6d3cf", mobile ? 60 : 90));
      b2.style.right = "16%"; b2.style.top = "90px"; b2.style.animationDelay = "2.2s";
      root.appendChild(b1); root.appendChild(b2);
      // bottom-left balloon cluster
      corner(root, { left: "10px", bottom: "-6px" }, balloonSVG("#c9ccd6", mobile ? 28 : 40));
      corner(root, { left: (mobile ? 36 : 52) + "px", bottom: "-14px" }, balloonSVG("#e7a8a8", mobile ? 30 : 44));
      corner(root, { left: (mobile ? 64 : 98) + "px", bottom: "-4px" }, balloonSVG("#8e7cc3", mobile ? 26 : 38));
    }
  }

  function buildFall(root) {
    var layer = el("div", "xm-layer");
    var n = isMobile() ? 16 : 26, i, f;
    for (i = 0; i < n; i++) {
      if (isXmas) {
        f = el("span", "xm-flake");
        var s = rnd(3, 7);
        f.style.width = f.style.height = s + "px";
      } else {
        f = el("span", "xm-conf");
        f.style.width = rnd(4, 7) + "px"; f.style.height = rnd(7, 12) + "px";
        f.style.background = ["#f0b9b4", "#c9ccd6", "#d6c8ff", "#ffffff", "#e7a8a8"][i % 5];
      }
      f.style.left = rnd(0, 100).toFixed(1) + "%";
      f.style.setProperty("--dx", rnd(-60, 60).toFixed(0) + "px");
      f.style.animationDuration = rnd(9, 18).toFixed(1) + "s";
      f.style.animationDelay = (-rnd(0, 18)).toFixed(1) + "s";
      layer.appendChild(f);
    }
    root.appendChild(layer);
  }

  /* ------------------------------------------------------------------ */
  /* 6. Logo hat                                                         */
  /* ------------------------------------------------------------------ */
  var AUTO_SELECTORS = [
    'header [class*="logo" i] img', 'header [class*="logo" i] svg',
    'header a[href="/"] img', 'header a[href="/"] svg',
    'nav a[href="/"] img', 'nav a[href="/"] svg',
    'a[class*="logo" i] img', '[class*="logo" i] img', '[class*="brand" i] img',
    'img[alt*="logo" i]', 'img[src*="logo" i]',
    'header img', 'nav img',
    'header a[href="/"]', 'nav a[href="/"]', '[class*="logo" i]'
  ];
  var hatEl = null, logoEl = null, rafId = 0;

  function usable(node) {
    if (!node || !document.body.contains(node)) return false;
    if (node.closest && node.closest(".xm-layer,.xm-hat,.xm-overlay,.xm-garland")) return false;
    var r = node.getBoundingClientRect();
    if (r.width < 24 || r.height < 12) return false;
    if (r.top + (window.pageYOffset || 0) > 420) return false;
    var cs = window.getComputedStyle(node);
    return cs.visibility !== "hidden" && cs.display !== "none";
  }

  function findLogo() {
    var sels = CONFIG.logo.selector ? [CONFIG.logo.selector].concat(AUTO_SELECTORS) : AUTO_SELECTORS;
    for (var i = 0; i < sels.length; i++) {
      var list;
      try { list = document.querySelectorAll(sels[i]); } catch (e) { continue; }
      for (var j = 0; j < list.length; j++) { if (usable(list[j])) return list[j]; }
    }
    return null;
  }

  function placeHat() {
    rafId = 0;
    if (!CONFIG.logo.hat) return;
    if (!logoEl || !usable(logoEl)) {
      var found = findLogo();
      if (found !== logoEl) { logoEl = found; }
    }
    if (!logoEl) { if (hatEl) hatEl.style.opacity = "0"; return; }
    if (!hatEl) {
      hatEl = el("div", "xm-hat", isXmas ? santaHatSVG() : partyHatSVG());
      document.body.appendChild(hatEl);
    }
    var r = logoEl.getBoundingClientRect();
    if (r.width < 4 || r.bottom < 0 || r.top > window.innerHeight) { hatEl.style.opacity = "0"; return; }
    var squarish = r.width / r.height < 1.8;
    var w = squarish ? r.width * 0.7 : Math.min(r.height * 1.05, r.width * 0.5);
    w = Math.max(26, Math.min(74, w));
    var hatH = w * (isXmas ? 0.9 : 1.1);
    var left = squarish ? r.left + r.width * 0.2 : r.left - w * 0.1;
    var top = r.top - hatH * (isXmas ? 0.7 : 0.78);
    if (top < 1) top = 1;
    hatEl.style.width = w + "px";
    hatEl.style.left = left.toFixed(1) + "px";
    hatEl.style.top = top.toFixed(1) + "px";
    hatEl.style.transform = "rotate(" + (isXmas ? -8 : 10) + "deg)";
    hatEl.style.opacity = "1";
  }

  function schedulePlace() { if (!rafId) rafId = window.requestAnimationFrame(placeHat); }

  function startLogoHat() {
    if (!CONFIG.logo.hat) return;
    schedulePlace();
    window.addEventListener("scroll", schedulePlace, { passive: true });
    window.addEventListener("resize", schedulePlace);
    window.addEventListener("load", schedulePlace);
    [400, 1200, 2500, 5000].forEach(function (ms) { setTimeout(schedulePlace, ms); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedulePlace);
    if (window.MutationObserver) {
      var timer = 0;
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var t = muts[i].target;
          if (t && t.closest && t.closest(".xm-layer,.xm-hat,.xm-overlay,.xm-garland,.xm-hang,.xm-corner,.xm-ground")) continue;
          clearTimeout(timer); timer = setTimeout(schedulePlace, 200); return;
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  /* ------------------------------------------------------------------ */
  /* 7. Pop-up                                                           */
  /* ------------------------------------------------------------------ */
  function buildPopup() {
    var msg = isXmas ? CONFIG.messages.christmas : CONFIG.messages.newYear;
    var title = msg.title;
    if (isXmas && CONFIG.brand) title += " from " + CONFIG.brand;
    var prevFocus = document.activeElement;

    var overlay = el("div", "xm-overlay" + (isXmas ? "" : " xm-ny"));
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "xm-title");

    var card = el("div", "xm-card");
    var cf = el("div", "xm-cf");
    var pal = isXmas ? ["#b3202f", "#2d7a53", "#d9b765", "#b3202f"] : ["#f0b9b4", "#c9ccd6", "#d6c8ff", "#ffffff"];
    for (var i = 0; i < 14; i++) {
      var d = el("span", "xm-dot");
      d.style.left = rnd(0, 100).toFixed(1) + "%";
      d.style.background = pal[i % pal.length];
      d.style.setProperty("--dx", rnd(-25, 25).toFixed(0) + "px");
      d.style.animationDuration = rnd(4, 8).toFixed(1) + "s";
      d.style.animationDelay = (-rnd(0, 6)).toFixed(1) + "s";
      cf.appendChild(d);
    }
    card.appendChild(cf);

    var x = el("button", "xm-x", "&times;");
    x.type = "button";
    x.setAttribute("aria-label", "Close greeting");
    card.appendChild(x);

    var iconHolder = el("div", null, isXmas ? giftIconSVG() : clockIconSVG());
    card.appendChild(iconHolder.firstChild);
    var kicker = el("p", "xm-kicker"); kicker.textContent = msg.kicker;
    var h = el("h2", "xm-title"); h.id = "xm-title"; h.textContent = title;
    var body = el("p", "xm-body"); body.textContent = msg.body;
    card.appendChild(kicker); card.appendChild(h); card.appendChild(body);

    var link = CONFIG.popup.buttonLink;
    var btn = link ? el("a", "xm-btn") : el("button", "xm-btn");
    if (link) btn.href = link; else btn.type = "button";
    btn.textContent = msg.button;
    card.appendChild(btn);

    overlay.appendChild(card);
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { requestAnimationFrame(function () { overlay.classList.add("xm-show"); }); });
    x.focus();

    function close() {
      document.removeEventListener("keydown", onKey, true);
      overlay.classList.remove("xm-show");
      setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 350);
      if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch (e) {} }
    }
    function onKey(e) {
      if (e.key === "Escape") { close(); return; }
      if (e.key === "Tab") {
        var f = card.querySelectorAll("button,a[href]"), first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener("keydown", onKey, true);
    x.addEventListener("click", close);
    btn.addEventListener("click", close);
    overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) close(); });
  }

  /* ------------------------------------------------------------------ */
  /* 8. Start                                                            */
  /* ------------------------------------------------------------------ */
  function init() {
    if (document.getElementById("xm-style")) return;
    var style = document.createElement("style");
    style.id = "xm-style";
    style.textContent = CSS;
    document.head.appendChild(style);

    var root = el("div", "xm-root");
    root.setAttribute("aria-hidden", "true");
    root.setAttribute("data-xm-theme", theme);
    if (CONFIG.snow) buildFall(root);
    if (CONFIG.lights) buildGarland(root);
    if (CONFIG.decorations) buildDecorations(root);
    document.body.appendChild(root);

    startLogoHat();
    if (CONFIG.popup.showOnEveryVisit) buildPopup();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
