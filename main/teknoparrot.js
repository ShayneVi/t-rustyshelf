// ((T)rustyShelf, ShayneVi's fork) TeknoParrot games kept the RetroBat way: one "<Name>.game" folder per game in the
// games folder (D:\teknoparrot\HOTD4SP.game\elf\hod4M.elf …), each one set up in TeknoParrot as UserProfiles\<Name>.xml.
//
// profileFor(): the profile that goes with a game folder: UserProfiles\<Name>.xml, else the profile (user's own first,
//   then TeknoParrot's GameProfiles templates) whose game program is inside the folder. A template is copied into
//   UserProfiles, as TeknoParrot's own "Add game" does.
// prepare(): just before Play. A profile whose <GamePath> no longer exists (the games were moved to another drive, or
//   RetroBat set them up from another folder) is pointed at the program inside the game's folder, so TeknoParrot can
//   start it. The profile is backed up once first (<Name>.xml.trustyshelf-bak).
// title(): a profile's game name (<GameNameInternal>, or <GameName> in older profiles).
const fs = require('fs');
const path = require('path');

const isFile = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const isDir = f => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const unxml = s => s.replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const toxml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const tag = (t, name) => { const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(t); return m ? unxml(m[1]).trim() : ''; };

// ("Name,game" too: one slip of the finger, and the profile RetroBat made says it that way as well)
const isGameDir = name => /[.,]game$/i.test(name);
const gameName = dir => path.basename(dir).replace(/[.,]game$/i, '');
const profilesDir = exe => path.join(path.dirname(exe || ''), 'UserProfiles');
const templatesDir = exe => path.join(path.dirname(exe || ''), 'GameProfiles');

// a profile's game name: '' = none; null = not a TeknoParrot profile at all
function titleOfText(t) {
  if (!/<GameProfile[\s>]/.test(t)) return null;
  return (tag(t, 'GameNameInternal') || tag(t, 'GameName')).replace(/[\\/:*?"<>|]/g, '-').trim();
}
function title(file) {
  let t = ''; try { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(65536); t = b.slice(0, fs.readSync(fd, b, 0, b.length, 0)).toString('utf8'); } finally { fs.closeSync(fd); } } catch { return ''; }
  return titleOfText(t);
}

// every file name inside a game folder (lower case → full path), a few levels deep: the programs a profile can name
function filesIn(dir, depth = 5, out = new Map(), budget = { n: 20000 }) {
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (--budget.n < 0) break;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) filesIn(full, depth - 1, out, budget); }
    else if (!out.has(e.name.toLowerCase())) out.set(e.name.toLowerCase(), full);
  }
  return out;
}

// the programs a profile starts: <GamePath>'s and <GamePath2>'s file names, and <ExecutableName> / <ExecutableName2> ("a.elf;b.elf")
function programsOf(t) {
  const names = [];
  for (const k of ['GamePath', 'GamePath2']) { const p = tag(t, k); if (p) names.push(path.win32.basename(p)); }
  for (const k of ['ExecutableName', 'ExecutableName2']) for (const n of tag(t, k).split(';')) if (n.trim()) names.push(n.trim());
  return [...new Set(names.map(n => n.toLowerCase()))];
}

// a profile's programs, remembered while the file is unchanged (a scan asks about every game folder; GameProfiles holds hundreds)
const progMemo = new Map();
function progsOf(f) {
  let mt = 0; try { mt = fs.statSync(f).mtimeMs; } catch { return null; }
  const m = progMemo.get(f); if (m && m.mt === mt) return m.p;
  const t = read(f), p = titleOfText(t) == null ? null : programsOf(t);
  progMemo.set(f, { mt, p }); return p;
}
function xmlsIn(dir) { try { return fs.readdirSync(dir).filter(n => /\.xml$/i.test(n)).map(n => path.join(dir, n)); } catch { return []; } }

// the profile for a game folder: { file, made, template } or null. make: false = only look (a template isn't copied;
// it's returned as { file: <the template>, template: true })
function profileFor(exe, gameDir, { make = true } = {}) {
  if (!exe) return null;
  const name = gameName(gameDir), user = profilesDir(exe);
  const own = path.join(user, name + '.xml'); if (isFile(own)) return { file: own, made: false };
  // no profile by that name: the one whose game program is in this folder (the user's own profiles, then the templates)
  const files = filesIn(gameDir);
  const hit = list => list.find(f => { const pr = progsOf(f); return !!pr && pr.some(n => files.has(n)); });
  const u = hit(xmlsIn(user)); if (u) return { file: u, made: false };
  const tpl = hit(xmlsIn(templatesDir(exe))); if (!tpl) return null;
  if (!make) return { file: tpl, made: false, template: true };
  // a template: TeknoParrot plays a game from its UserProfiles copy
  const dest = path.join(user, path.basename(tpl));
  try { fs.mkdirSync(user, { recursive: true }); if (!isFile(dest)) fs.copyFileSync(tpl, dest); } catch { return null; }
  return { file: dest, made: true };
}

// a game folder's name on the shelf: its profile's game name, else the folder's own name
function folderTitle(exe, gameDir) {
  const p = profileFor(exe, gameDir, { make: false });
  const t = p ? title(p.file) : '';
  return t || gameName(gameDir);
}

// Play: the profile ready for this game folder → its path (TeknoParrot is given its file name: --profile=<Name>.xml)
function prepare(exe, gameDir, log = () => {}) {
  if (!exe || !isFile(exe)) throw new Error("TeknoParrot isn't set up: choose TeknoParrotUi.exe in Settings → Library → TeknoParrot.");
  const p = profileFor(exe, gameDir);
  if (!p) throw new Error(`TeknoParrot has no profile for ${path.basename(gameDir)}. Open TeknoParrot, add this game once (Add Game), then press Play again.`);
  let t = read(p.file), changed = false, files = null;
  for (const k of ['GamePath', 'GamePath2']) {
    const m = new RegExp(`<${k}>([^<]*)</${k}>`).exec(t); if (!m) continue;
    const cur = unxml(m[1]).trim();
    // GamePath2 is empty for most games; one that is there and still exists is left alone
    if (!cur && k === 'GamePath2') continue;
    if (cur && isFile(cur)) continue;
    // the same place inside this folder (E:\RetroBat\roms\teknoparrot\HOTD4SP.game\elf\hod4M.elf → <this folder>\elf\hod4M.elf),
    // else the program's name anywhere in it
    const rel = /[.,]game[\\/](.+)$/i.exec(cur);
    let found = rel && isFile(path.join(gameDir, ...rel[1].split(/[\\/]/))) ? path.join(gameDir, ...rel[1].split(/[\\/]/)) : '';
    files = files || filesIn(gameDir);
    const want = cur ? path.win32.basename(cur).toLowerCase() : '';
    if (!found) found = want && files.get(want);
    // (an empty GamePath: the first of the profile's programs that's in the folder)
    if (!found && k === 'GamePath') for (const n of programsOf(t)) { if (files.has(n)) { found = files.get(n); break; } }
    // (a profile naming a program this folder doesn't have, as Sonic Dash Extreme's did: the one program here that TeknoParrot's
    // patcher has patched, which it marks by keeping the untouched copy beside it as "<program>.original")
    if (!found && k === 'GamePath') { const patched = [...files.keys()].filter(n => /\.exe\.original$/i.test(n)).map(n => n.slice(0, -9)).filter(n => files.has(n) && !/^(amdaemon|hwvalue|rotate|testmode[^.]*)\.exe$/i.test(n));
      if (patched.length === 1) found = files.get(patched[0]); }
    if (!found) { if (k === 'GamePath') throw new Error(`${path.basename(gameDir)} doesn't have the game's program (${want || 'the one TeknoParrot names'}) inside it.`); continue; }
    t = t.slice(0, m.index) + `<${k}>${toxml(found)}</${k}>` + t.slice(m.index + m[0].length); changed = true;
    log(`TeknoParrot: ${path.basename(p.file)} ${k} → ${found}`);
  }
  if (changed) {
    const bak = p.file + '.trustyshelf-bak';
    try { if (!p.made && !isFile(bak)) fs.copyFileSync(p.file, bak); } catch {}
    fs.writeFileSync(p.file + '.part', t); fs.renameSync(p.file + '.part', p.file);
  }
  return p.file;
}

module.exports = { isGameDir, gameName, profilesDir, title, titleOfText, folderTitle, profileFor, prepare };
