// ((T)rustyShelf) TeknoParrot kept the RetroBat way: "<Name>.game" folders in the games folder, profiles in
// TeknoParrot\UserProfiles that point at another drive. The shelf shows each game once by its real name, and Play points
// the profile at the program in the game's folder (and makes a profile from GameProfiles when there's none).
const fs = require('fs'), path = require('path'), os = require('os');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-')), emuDir = path.join(root, 'emulators', 'teknoparrot'), games = path.join(root, 'roms');
const w = (f, t = '') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const prof = (name, game, gp, exe) => `\uFEFF<?xml version="1.0" encoding="utf-8"?>\n<GameProfile xmlns:xsi="x">\n  <ProfileName>${name}</ProfileName>\n  <GameNameInternal>${game}</GameNameInternal>\n  <GamePath>${gp}</GamePath>\n  <ExecutableName>${exe}</ExecutableName>\n  <GamePath2></GamePath2>\n</GameProfile>\n`;
const exe = path.join(emuDir, 'TeknoParrotUi.exe'); w(exe, 'MZ');
w(path.join(emuDir, 'UserProfiles', 'HOTD4SP.xml'), prof('HOTD4SP', 'The House of the Dead 4 Special', 'E:\\RetroBat\\roms\\teknoparrot\\HOTD4SP.game\\elf\\hod4M.elf', 'hod4M.elf'));
w(path.join(emuDir, 'UserProfiles', 'AfterDark.xml'), prof('AfterDark', 'After Dark &amp; Co', 'E:\\RetroBat\\roms\\teknoparrot\\AfterDark.game\\ad.exe', 'ad.exe'));
w(path.join(emuDir, 'UserProfiles', 'Elsewhere.xml'), prof('Elsewhere', 'Set Up Elsewhere', 'C:\\x\\e.exe', 'e.exe'));
w(path.join(emuDir, 'GameProfiles', 'Spicy.xml'), prof('Spicy', 'Too Spicy', '', 'apacheM_HD.elf;apacheM.elf'));
w(path.join(games, 'HOTD4SP.game', 'elf', 'hod4M.elf'), 'x'); w(path.join(games, 'HOTD4SP.game', 'fs', 'cfg.xml'), '<x/>');
w(path.join(games, 'AfterDark2.game', 'bin', 'ad.exe'), 'x');
w(path.join(games, 'Spicy.game', 'elf', 'apacheM.elf'), 'x');
w(path.join(games, 'Mystery.game', 'nothing.txt'), 'x');
const { CONSOLES } = require('../../main/systems'), scanner = require('../../main/scanner');
const def = CONSOLES.find(c => c.id === 'teknoparrot'); ok(!!def, 'TeknoParrot shelf exists');
const sc = { emulator: exe, romDirs: [games, path.join(emuDir, 'UserProfiles')] };
const list = scanner.scanSystem(def, sc, true), titles = list.map(g => g.title).sort();
console.log('  ', JSON.stringify(titles));
ok(titles.includes('The House of the Dead 4 Special'), 'a .game folder is named by its profile');
ok(titles.includes('After Dark & Co') && titles.filter(t => /After Dark/.test(t)).length === 1, 'a folder with a differently named profile is found by its program, once');
ok(titles.includes('Too Spicy'), "a folder with only TeknoParrot's template is named from it");
ok(titles.includes('Mystery'), 'a folder with no profile keeps its own name');
ok(titles.includes('Set Up Elsewhere'), 'a profile with no folder here is still a game');
ok(titles.length === 5, 'nothing shown twice, and no file inside a game folder became a game');
const tpm = require('../../main/teknoparrot');
const p1 = tpm.prepare(exe, path.join(games, 'HOTD4SP.game'));
const t1 = fs.readFileSync(p1, 'utf8');
ok(path.basename(p1) === 'HOTD4SP.xml' && t1.includes(`<GamePath>${path.join(games, 'HOTD4SP.game', 'elf', 'hod4M.elf')}</GamePath>`), 'Play points the profile at the program in the folder');
ok(t1.charCodeAt(0) === 0xFEFF && fs.existsSync(p1 + '.trustyshelf-bak'), 'the profile keeps its BOM and is backed up first');
const p2 = tpm.prepare(exe, path.join(games, 'Spicy.game'));
ok(path.dirname(p2) === path.join(emuDir, 'UserProfiles') && fs.readFileSync(p2, 'utf8').includes(path.join(games, 'Spicy.game', 'elf', 'apacheM.elf')), "a template becomes the user's profile, pointed at the program");
const p3 = tpm.prepare(exe, path.join(games, 'AfterDark2.game'));
ok(path.basename(p3) === 'AfterDark.xml' && fs.readFileSync(p3, 'utf8').includes(path.join(games, 'AfterDark2.game', 'bin', 'ad.exe')), 'the differently named profile is the one fixed');
let err = ''; try { tpm.prepare(exe, path.join(games, 'Mystery.game')); } catch (e) { err = e.message; }
ok(/no profile/.test(err), 'a folder TeknoParrot has no profile for says how to add it');
w(path.join(emuDir, 'UserProfiles', 'Ghost.xml'), prof('Ghost', 'Ghostbusters', 'E:\\RetroBat\\roms\\teknoparrot\\Ghost.game\\pm\\game', 'game'));
w(path.join(games, 'Ghost.game', 'a', 'game'), 'x'); w(path.join(games, 'Ghost.game', 'pm', 'game'), 'x');
ok(fs.readFileSync(tpm.prepare(exe, path.join(games, 'Ghost.game')), 'utf8').includes(path.join(games, 'Ghost.game', 'pm', 'game') + '</GamePath>'), "the program in the profile's own place inside the folder wins over one with the same name elsewhere");
// Sonic Dash Extreme: its profile names game.exe, the folder has exe\SonicDash_R_Ring.exe (patched: .original beside it)
w(path.join(emuDir, 'UserProfiles', 'SonicDashExtreme.xml'), prof('SonicDashExtreme', 'Sonic Dash Extreme', 'E:\\RetroBat\\roms\\teknoparrot\\SonicBlastHeroes.game\\game.exe', ''));
for (const n of ['SonicDash_R_Ring.exe', 'SonicDash_R_Ring.exe.original', 'TestMode_x86.exe', 'rotate.exe']) w(path.join(games, 'SonicDashExtreme.game', 'exe', n), 'x');
ok(fs.readFileSync(tpm.prepare(exe, path.join(games, 'SonicDashExtreme.game')), 'utf8').includes(path.join(games, 'SonicDashExtreme.game', 'exe', 'SonicDash_R_Ring.exe') + '</GamePath>'), "a profile naming a program the folder lacks gets the folder's patched program");
// "Name,game": a slip of the finger is still the game
w(path.join(emuDir, 'UserProfiles', 'TSR.xml'), prof('TSR', 'Transformers Shadows Rising', 'E:\\RetroBat\\roms\\teknoparrot\\TSR,game\\Sega\\T2\\Transformers2.exe', 'shell.exe;Transformers2.exe'));
w(path.join(games, 'TSR,game', 'Sega', 'T2', 'Transformers2.exe'), 'x');
ok(scanner.scanSystem(def, sc, true).filter(g => g.title === 'Transformers Shadows Rising').length === 1, 'a "Name,game" folder is found, once');
ok(fs.readFileSync(tpm.prepare(exe, path.join(games, 'TSR,game')), 'utf8').includes(path.join(games, 'TSR,game', 'Sega', 'T2', 'Transformers2.exe')), 'and starts');
const { buildArgs } = require('../../main/launcher');
const args = buildArgs(def.gameArgs, p1); ok(args.includes('--profile=HOTD4SP.xml'), 'TeknoParrot is given the profile: ' + args.join(' '));
fs.rmSync(root, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
