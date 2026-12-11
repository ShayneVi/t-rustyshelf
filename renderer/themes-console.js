// (ShayneVi's fork) The Console theme: a backdrop that matches the shelf you're on, a different one for every console and
// emulator shelf. Each shelf gets a motif in the spirit of its machine (GameCube cubes, PS2 light pillars, PS3 / PSP waves,
// Xbox honeycomb, Game Boy LCD dots, arcade circuit boards, CD consoles' disc rings, computers' text screens…) drawn in
// that shelf's own colours (its STYLE tint and glow), so the new RetroBat shelves get theirs too.
// Loaded after themes-extra.js: it joins window.BS_EXTRA_THEMES, so the shelf (app.js), Settings' tiles and the moving
// layer (themefx.js) pick it up like the others. app.js tells it which shelf is showing (window.bsShelfId / bsShelfStyle).
// As with the other themes, the backdrop is complete on its own; fx only adds slow motion on top for some motifs.
(function () {
  if (!Array.isArray(window.BS_EXTRA_THEMES) || window.BS_EXTRA_THEMES.some(t => t && t.id === 'console')) return;
  const hsl = (h, s, l, a = 1) => `hsla(${((Math.round(h) % 360) + 360) % 360},${s}%,${l}%,${a})`;
  const svg = (vb, body, par) => `url("data:image/svg+xml,${(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='${vb}' preserveAspectRatio='${par || 'xMidYMid slice'}'>${body}</svg>`)
    .replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}")`;
  const seeded = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); const n = m ? parseInt(m[1], 16) : 0x334455; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgba = (h, a) => { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})`; };
  const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
  const R = n => Math.round(n);

  // which motif each shelf wears
  const MOTIF = {
    gc: 'cubes', triforce: 'cubes', wii: 'pinstripe', wiiu: 'pinstripe', nds: 'pinstripe', n3ds: 'pinstripe', sw: 'split', sw2: 'split',
    psx: 'pillars', ps2: 'pillars', ps3: 'waves', psp: 'waves', psvita: 'waves', ps4: 'particles', ps5: 'particles',
    x360: 'hex', xbox: 'hex', xboxone: 'hex', xsx: 'hex', xone: 'hex', pc: 'grid', custom: 'grid', home: 'particles', all: 'particles', media: 'particles',
    nes: 'pixels', fds: 'pixels', snes: 'scan', n64: 'stars', n64dd: 'stars', virtualboy: 'scan', gb: 'lcd', gbc: 'lcd', gba: 'lcd', pokemini: 'lcd', gameandwatch: 'lcd',
    megadrive: 'scan', mastersystem: 'scan', sg1000: 'pixels', gamegear: 'lcd', sega32x: 'stars', segacd: 'rings', saturn: 'rings', dreamcast: 'swirl',
    pcengine: 'scan', supergrafx: 'scan', neogeo: 'circuit', arcade: 'circuit', atari2600: 'scan', atarilynx: 'lcd', wonderswan: 'lcd', wswanc: 'lcd',
    dos: 'terminal', ngp: 'lcd', ngpc: 'lcd', gamecom: 'lcd', vectrex: 'stars', jaguar: 'scan',
    c64: 'rainbow', c128: 'rainbow', vic20: 'rainbow', zxspectrum: 'rainbow', zx81: 'terminal', apple2: 'rainbow', amstradcpc: 'rainbow', atari800: 'rainbow', atarist: 'rainbow',
    pico8: 'pixels', tic80: 'pixels', arduboy: 'lcd', scummvm: 'terminal', doom: 'grid', flash: 'particles',
  };
  const more = id => (window.BS_SYSTEMS_MORE || []).find(r => r && r.id === id);
  function motifOf(id) {
    if (MOTIF[id]) return MOTIF[id];
    const r = more(id); if (!r) return 'particles';
    if (r.kind === 'Arcade') return 'circuit';
    if (r.kind === 'Computer' || r.kind === 'Game engine' || r.kind === 'Adventure games') return 'terminal';
    if (r.kind === 'Fantasy console') return 'pixels';
    if (r.kind === 'Handheld') return 'lcd';
    if (r.media === 'disc') return 'rings';
    return 'scan';
  }
  const cur = () => { let id = '', s = null; try { id = window.bsShelfId ? window.bsShelfId() : ''; s = window.bsShelfStyle ? window.bsShelfStyle() : null; } catch {}
    const t = (s && Array.isArray(s.tint)) ? s.tint : ['#2a3550', '#0a0d16']; return { id, A: t[0], D: t[1], G: (s && s.glow) || mix(t[0], '#ffffff', .5), hue: s && s.hue != null ? s.hue : 220 }; };

  // ---------- the motifs: each one an SVG (1600 x 900, cropped to the screen) in the shelf's colours ----------
  const DRAWN = {};
  const M = {
    cubes(c) { // isometric cubes, three shades of the shelf's colour, fading towards the middle
      const top = mix(c.A, '#ffffff', .12), left = mix(c.A, c.D, .45), right = mix(c.A, c.D, .7);
      const cube = `<path d='M30 0L60 17.3V52L30 34.6L0 52V17.3Z' fill='${top}'/><path d='M0 17.3L30 34.6V69.3L0 52Z' fill='${left}'/><path d='M60 17.3L30 34.6V69.3L60 52Z' fill='${right}'/>`;
      return svg('0 0 1600 900', `<defs><pattern id='c' width='60' height='104' patternUnits='userSpaceOnUse'><g>${cube}</g><g transform='translate(30 52)'>${cube}</g><g transform='translate(-30 52)'>${cube}</g></pattern>` +
        `<radialGradient id='f' cx='.5' cy='.5' r='.62'><stop offset='.35' stop-color='#000' stop-opacity='1'/><stop offset='1' stop-color='#000' stop-opacity='0'/></radialGradient><mask id='m'><rect width='1600' height='900' fill='white'/><rect width='1600' height='900' fill='url(#f)'/></mask></defs>` +
        `<rect width='1600' height='900' fill='url(#c)' opacity='.38' mask='url(#m)'/>`);
    },
    pinstripe(c) { // clean thin lines and a soft white light from above (the Wii / DS menus)
      let l = ''; for (let y = 0; y < 900; y += 14) l += `<line x1='0' y1='${y}' x2='1600' y2='${y}' stroke='${c.G}' stroke-opacity='.07'/>`;
      return svg('0 0 1600 900', `<defs><radialGradient id='w' cx='.5' cy='0' r='.75'><stop offset='0' stop-color='#ffffff' stop-opacity='.22'/><stop offset='1' stop-color='#ffffff' stop-opacity='0'/></radialGradient></defs>${l}<rect width='1600' height='900' fill='url(#w)'/>` +
        `<rect x='0' y='820' width='1600' height='2' fill='${c.G}' opacity='.3'/>`);
    },
    split(c) { // the two Joy-Con colours, one each side
      return svg('0 0 1600 900', `<defs><radialGradient id='l' cx='0' cy='.5' r='.7'><stop offset='0' stop-color='#00b4e0' stop-opacity='.5'/><stop offset='1' stop-color='#00b4e0' stop-opacity='0'/></radialGradient>` +
        `<radialGradient id='r' cx='1' cy='.5' r='.7'><stop offset='0' stop-color='#ff3c4b' stop-opacity='.5'/><stop offset='1' stop-color='#ff3c4b' stop-opacity='0'/></radialGradient></defs>` +
        `<rect width='1600' height='900' fill='url(#l)'/><rect width='1600' height='900' fill='url(#r)'/><rect x='797' y='0' width='6' height='900' fill='#ffffff' opacity='.06'/>`, 'none');
    },
    pillars(c) { // tall columns of light rising from the floor (the PlayStation start-up)
      const rnd = seeded(11); let b = '';
      for (let i = 0; i < 34; i++) { const x = R(rnd() * 1600), w = R(8 + rnd() * 34), h = R(120 + rnd() * rnd() * 620), o = (.06 + rnd() * .2).toFixed(2);
        b += `<rect x='${x}' y='${900 - h}' width='${w}' height='${h}' fill='url(#p)' opacity='${o}'/>`; }
      return svg('0 0 1600 900', `<defs><linearGradient id='p' x1='0' y1='1' x2='0' y2='0'><stop offset='0' stop-color='${c.G}' stop-opacity='.9'/><stop offset='1' stop-color='${c.G}' stop-opacity='0'/></linearGradient></defs>${b}`);
    },
    waves(c) { // long ribbons of light flowing across (the XMB)
      let p = ''; const rnd = seeded(5);
      for (let k = 0; k < 7; k++) { const y0 = 360 + k * 24 + rnd() * 30, a = 60 + rnd() * 90, ph = rnd() * 6; let d = '';
        for (let x = -40; x <= 1640; x += 40) { const y = y0 + Math.sin(x / 260 + ph) * a + Math.sin(x / 90 + ph * 2) * 8; d += (x < 0 ? 'M' : 'L') + R(x) + ' ' + R(y); }
        p += `<path d='${d}' fill='none' stroke='${k % 3 ? c.G : '#ffffff'}' stroke-opacity='${(.08 + k * .025).toFixed(3)}' stroke-width='${(1 + (k % 3) * 1.2).toFixed(1)}'/>`; }
      return svg('0 0 1600 900', p);
    },
    particles(c) { // soft bokeh drifting in the dark
      const rnd = seeded(3); let b = '';
      for (let i = 0; i < 46; i++) { const x = R(rnd() * 1600), y = R(rnd() * 900), r = R(6 + rnd() * rnd() * 60), o = (.04 + rnd() * .14).toFixed(2); b += `<circle cx='${x}' cy='${y}' r='${r}' fill='${i % 4 ? c.G : '#ffffff'}' opacity='${o}'/>`; }
      return svg('0 0 1600 900', b);
    },
    hex(c) { // a honeycomb glowing from the middle
      const hx = `<path d='M28 0L56 16V48L28 64L0 48V16Z' fill='none' stroke='${c.G}' stroke-width='1.4'/>`;
      return svg('0 0 1600 900', `<defs><pattern id='h' width='56' height='96' patternUnits='userSpaceOnUse'>${hx}<g transform='translate(28 48)'>${hx}</g><g transform='translate(-28 48)'>${hx}</g></pattern>` +
        `<radialGradient id='f' cx='.5' cy='.58' r='.6'><stop offset='0' stop-color='white' stop-opacity='.9'/><stop offset='1' stop-color='white' stop-opacity='.1'/></radialGradient><mask id='m'><rect width='1600' height='900' fill='url(#f)'/></mask></defs>` +
        `<rect width='1600' height='900' fill='url(#h)' opacity='.2' mask='url(#m)'/>`);
    },
    pixels(c) { // big pixels crumbling in from the edges (8-bit)
      const rnd = seeded(8); let b = ''; const S = 40;
      for (let y = 0; y < 900; y += S) for (let x = 0; x < 1600; x += S) { const ex = Math.min(x, 1600 - x) / 800, ey = Math.min(y, 900 - y) / 450, e = Math.min(ex, ey * 1.4);
        if (rnd() > e * 2.6 && rnd() < .55) b += `<rect x='${x}' y='${y}' width='${S - 3}' height='${S - 3}' fill='${rnd() < .3 ? '#ffffff' : c.G}' opacity='${(.05 + rnd() * .16).toFixed(2)}'/>`; }
      return svg('0 0 1600 900', b);
    },
    scan(c) { // scanlines over a glowing horizon with the stripes of retro box art
      let s = ''; const cols = [c.G, mix(c.G, '#ffffff', .35), mix(c.A, '#ffffff', .2), c.A];
      cols.forEach((col, i) => { s += `<rect x='0' y='${640 + i * 22}' width='1600' height='${12 - i * 2}' fill='${col}' opacity='${(.32 - i * .05).toFixed(2)}'/>`; });
      return svg('0 0 1600 900', `<defs><pattern id='s' width='4' height='4' patternUnits='userSpaceOnUse'><rect width='4' height='1.6' fill='#000' opacity='.35'/></pattern></defs>${s}<rect width='1600' height='900' fill='url(#s)'/>`);
    },
    stars(c) { // a starfield
      const rnd = seeded(21); let b = '';
      for (let i = 0; i < 220; i++) { const x = R(rnd() * 1600), y = R(rnd() * 900), r = (rnd() * rnd() * 2.4 + .4).toFixed(1); b += `<circle cx='${x}' cy='${y}' r='${r}' fill='${i % 5 ? '#ffffff' : c.G}' opacity='${(.2 + rnd() * .6).toFixed(2)}'/>`; }
      return svg('0 0 1600 900', b);
    },
    lcd(c) { // a handheld's dot-matrix screen
      return svg('0 0 1600 900', `<defs><pattern id='d' width='9' height='9' patternUnits='userSpaceOnUse'><rect x='1' y='1' width='7' height='7' rx='1' fill='${c.G}' opacity='.07'/></pattern>` +
        `<linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='.2' stop-color='#ffffff' stop-opacity='0'/><stop offset='.32' stop-color='#ffffff' stop-opacity='.05'/><stop offset='.5' stop-color='#ffffff' stop-opacity='0'/></linearGradient></defs>` +
        `<rect width='1600' height='900' fill='url(#d)'/><rect width='1600' height='900' fill='url(#g)'/>`);
    },
    rings(c) { // a disc's rings, centred behind the shelf
      let r = ''; for (let i = 0; i < 16; i++) r += `<circle cx='800' cy='500' r='${70 + i * 46}' fill='none' stroke='${i % 4 ? c.G : '#ffffff'}' stroke-opacity='${(.14 - i * .006).toFixed(3)}' stroke-width='${i % 4 ? 1 : 2}'/>`;
      return svg('0 0 1600 900', `${r}<path d='M800 500L1600 120L1600 300Z' fill='#ffffff' opacity='.035'/><path d='M800 500L0 760L0 900L120 900Z' fill='#ffffff' opacity='.03'/>`);
    },
    swirl(c) { // a spiral (the Dreamcast)
      let d = ''; for (let i = 0; i <= 160; i++) { const th = i / 10, r = 22 * Math.exp(.2 * th), x = 800 + Math.cos(th) * r, y = 420 + Math.sin(th) * r * .82; d += (i ? 'L' : 'M') + R(x) + ' ' + R(y); }
      return svg('0 0 1600 900', `<path d='${d}' fill='none' stroke='${c.G}' stroke-opacity='.3' stroke-width='3'/><path d='${d}' fill='none' stroke='${c.G}' stroke-opacity='.06' stroke-width='40'/>`);
    },
    circuit(c) { // circuit-board traces (arcade boards)
      const rnd = seeded(17); let p = '';
      for (let i = 0; i < 46; i++) { let x = R(rnd() * 40) * 40, y = R(rnd() * 22) * 40, d = `M${x} ${y}`;
        for (let k = 0; k < 4; k++) { if (rnd() < .5) x += (rnd() < .5 ? -1 : 1) * R(2 + rnd() * 6) * 40; else y += (rnd() < .5 ? -1 : 1) * R(1 + rnd() * 4) * 40; d += `L${x} ${y}`; }
        p += `<path d='${d}' fill='none' stroke='${c.G}' stroke-opacity='.16' stroke-width='2'/><circle cx='${x}' cy='${y}' r='5' fill='none' stroke='${c.G}' stroke-opacity='.3' stroke-width='2'/>`; }
      return svg('0 0 1600 900', p);
    },
    terminal(c) { // a computer's screen of text lines and a cursor
      const rnd = seeded(29); let t = '';
      for (let y = 60; y < 860; y += 26) { if (rnd() < .2) continue; let x = 60; const n = 1 + R(rnd() * 6);
        for (let k = 0; k < n && x < 1540; k++) { const w = R(30 + rnd() * 160); t += `<rect x='${x}' y='${y}' width='${w}' height='9' fill='${c.G}' opacity='${(.04 + rnd() * .07).toFixed(2)}'/>`; x += w + 14; } }
      return svg('0 0 1600 900', `${t}<rect x='60' y='840' width='18' height='14' fill='${c.G}' opacity='.4'/>`);
    },
    rainbow(c) { // the rainbow stripes of the home-computer era, running across a corner
      const cols = ['#e8343a', '#f39a1e', '#f7d038', '#4fb648', '#2aa7e0']; let s = '';
      cols.forEach((col, i) => { s += `<path d='M${-200 + i * 46} 900L${700 + i * 46} 0L${740 + i * 46} 0L${-160 + i * 46} 900Z' fill='${col}' opacity='.16'/>`; });
      return svg('0 0 1600 900', s);
    },
    grid(c) { // a floor grid running to the horizon
      let g = ''; const hy = 520;
      for (let i = -20; i <= 20; i++) g += `<line x1='${800 + i * 40}' y1='${hy}' x2='${800 + i * 260}' y2='900' stroke='${c.G}' stroke-opacity='.12'/>`;
      for (let k = 1; k < 12; k++) { const y = hy + (900 - hy) * Math.pow(k / 12, 1.8); g += `<line x1='0' y1='${R(y)}' x2='1600' y2='${R(y)}' stroke='${c.G}' stroke-opacity='.1'/>`; }
      return svg('0 0 1600 900', g);
    },
  };
  function layer(c) {
    const m = motifOf(c.id), key = m + c.A + c.D + c.G;
    if (!DRAWN[key]) { try { DRAWN[key] = M[m](c); } catch { DRAWN[key] = 'none'; } }
    return { m, img: DRAWN[key] };
  }
  function tint(sh) {
    const c = cur(), { img } = layer(c);
    return [`radial-gradient(ellipse 46% 30% at 50% 57%,${hsl(sh, 70, 52, .3)},transparent 72%)`, `${img} 50% 50%/cover no-repeat`,
      `radial-gradient(ellipse 70% 55% at 50% 18%,${rgba(c.A, .55)},transparent 72%)`, 'radial-gradient(ellipse 95% 85% at 50% 50%,transparent 55%,rgba(0,0,0,.55))',
      `linear-gradient(180deg,${mix(c.A, c.D, .35)},${c.D} 62%,${mix(c.D, '#000000', .5)})`].join(',');
  }
  // the slow motion on top, by motif (nothing for the still ones; a still frame is the backdrop alone)
  function fx(k) {
    if (k.still) return;
    const c = cur(), m = motifOf(c.id), { g, W, H, t } = k; g.globalCompositeOperation = 'lighter';
    const [r, gg, b] = rgb(c.G), dot = (x, y, rr, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, `rgba(${r},${gg},${b},${a})`); gr.addColorStop(1, `rgba(${r},${gg},${b},0)`); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); };
    if (m === 'particles' || m === 'pinstripe') for (let i = 0; i < 14; i++) { const u = (t * (.008 + i * .0013) + i * .137) % 1, x = ((i * .618) % 1) * W + Math.sin(t * .2 + i) * W * .02, y = H * (1.05 - u * 1.1); dot(x, y, H * (.01 + (i % 4) * .006), .18 * Math.sin(u * Math.PI)); }
    else if (m === 'stars') for (let i = 0; i < 24; i++) { const x = ((i * .7548) % 1) * W, y = ((i * .5698) % 1) * H, a = Math.max(0, Math.sin(t * (.6 + (i % 5) * .2) + i * 2.1)); dot(x, y, H * .008, .5 * a * a); }
    else if (m === 'pillars') for (let i = 0; i < 10; i++) { const u = (t * .05 + i * .1) % 1, x = ((i * .381) % 1) * W, y = H * (1 - u); dot(x, y, H * .012, .35 * Math.sin(u * Math.PI)); }
    else if (m === 'waves') { for (let i = 0; i < 3; i++) { const u = (t * .03 + i / 3) % 1, x = u * W * 1.2 - W * .1, y = H * (.45 + i * .03) + Math.sin(x / W * 6.2 + i * 2) * H * .08; dot(x, y, H * .03, .3); } }
    else if (m === 'scan' || m === 'lcd' || m === 'terminal') { const y = ((t * .06) % 1.2 - .1) * H, gr = g.createLinearGradient(0, y - H * .05, 0, y + H * .05); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.5, `rgba(${r},${gg},${b},.06)`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, y - H * .05, W, H * .1); }
    else if (m === 'circuit' || m === 'grid' || m === 'hex' || m === 'cubes') for (let i = 0; i < 6; i++) { const u = (t * .07 + i / 6) % 1, x = ((i * .618 + u * .3) % 1) * W, y = ((i * .382) % 1) * H * .9; dot(x, y, H * .02, .25 * Math.sin(u * Math.PI)); }
    else if (m === 'rings' || m === 'swirl') { const a = t * .25, rr = H * .32; for (let i = 0; i < 3; i++) dot(W / 2 + Math.cos(a + i * 2.09) * rr * 1.2, H * .55 + Math.sin(a + i * 2.09) * rr * .7, H * .03, .22); }
  }
  window.BS_EXTRA_THEMES.push({ id: 'console', name: 'Console', halo: sh => sh, fx, tint,
    // (Settings' tile: four consoles' motifs at a glance)
    swatch: 'linear-gradient(90deg,rgba(0,180,224,.55) 0 25%,rgba(30,80,200,.6) 25% 50%,rgba(16,124,16,.6) 50% 75%,rgba(255,60,75,.55) 75%),repeating-linear-gradient(0deg,rgba(0,0,0,.3) 0 1px,transparent 1px 4px),#0b0d14' });
})();
