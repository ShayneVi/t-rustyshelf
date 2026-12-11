// From Game Library + by elfunas1143 (https://github.com/elfunas1143/game-library-plus, GPL-3.0), itself based on Boxshelf.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isImageBuf } = require('./imgcheck');

const clean = value => typeof value === 'string' ? value.trim().slice(0, 180) : '';
const normalize = value => clean(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const titleWords = value => normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const entityId = /^Q\d+$/;
const releaseId = /^[a-f0-9-]{36}$/i;
const wiki = 'https://www.wikidata.org/w/api.php?';
const archiveHost = /^(?:[a-z0-9-]+\.)*archive\.org$|^coverartarchive\.org$/i;
const userAgent = 'GameLibraryPlus (https://github.com/elfunas1143/game-library-plus)';

function create({ dir, fetch, fileUrl, soundtrack, image, archiveFetch = fetch, gameArt = async function* () {} }) {
  const index = path.join(dir, 'index.json');
  let writes = Promise.resolve();
  let lastMusicBrainz = 0;
  const releaseSearchCache = new Map();

  async function fromArchive(value, signal, accept) {
    let url = new URL(value);
    for (let hop = 0; hop < 6; hop++) {
      if (!archiveHost.test(url.hostname) || url.username || url.password || url.port) return null;
      if (url.protocol === 'http:') url.protocol = 'https:';
      if (url.protocol !== 'https:') return null;
      const response = await archiveFetch(url.href, { redirect: 'manual', signal, headers: { 'User-Agent': userAgent, Accept: accept } });
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) return null;
      url = new URL(location, url);
    }
    return null;
  }
  async function archiveJson(url) {
    const response = await fromArchive(url, AbortSignal.timeout(10000), 'application/json');
    return response?.ok ? response.json() : null;
  }
  async function json(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(6500), headers: { 'User-Agent': userAgent } });
    if (!response.ok) throw new Error('The online catalog is temporarily unavailable.');
    return response.json();
  }
  const wikidata = params => json(wiki + new URLSearchParams({ format: 'json', ...params }));

  async function games(input) {
    const query = titleWords(input);
    if (query.length < 2) return [];
    const params = { action: 'query', format: 'json', formatversion: '2', generator: 'search',
      gsrsearch: 'intitle:"' + query + '" hastemplate:"Infobox video game"', gsrnamespace: '0', gsrlimit: '24',
      prop: 'pageprops|pageimages', ppprop: 'wikibase_item', piprop: 'thumbnail', pithumbsize: '160', pilimit: '24', pilicense: 'any' };
    const [pages, matches, steam] = await Promise.allSettled([
      json('https://en.wikipedia.org/w/api.php?' + new URLSearchParams(params)),
      wikidata({ action: 'wbsearchentities', search: clean(input), language: 'en', uselang: 'en', limit: '20' }),
      json('https://store.steampowered.com/api/storesearch/?' + new URLSearchParams({ term: clean(input), l: 'english', cc: 'US' }))
    ]);
    const ranked = (pages.value?.query?.pages || []).sort((a, b) => a.index - b.index);
    const pagesById = new Map(ranked.map(page => [page.pageprops?.wikibase_item, page]));
    const ids = [...new Set([...ranked.map(page => page.pageprops?.wikibase_item), ...(matches.value?.search || []).map(item => item.id)]
      .filter(id => entityId.test(id)))].slice(0, 44);
    const steamGames = (steam.value?.items || []).filter(item => item.type === 'app' && Number.isSafeInteger(Number(item.id))
      && titleWords(item.name).includes(query) && !/\b(?:soundtrack|demo|artbook|expansion pass|costume set|persona set|bgm set|dlc)\b/i.test(item.name))
      .map(item => ({ id: 'steam:' + item.id, title: item.name.replace(/[®™]/g, ''), platform: 'PC',
        art: /^https:\/\/(?:[\w-]+\.)?(?:steamstatic\.com|akamaihd\.net|steampowered\.com)\//.test(item.tiny_image || '') ?
          item.tiny_image : '' }));
    let versions = [];
    if (ids.length) {
      try {
        const { entities = {} } = await wikidata({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels', languages: 'en', languagefallback: '1' });
        const candidates = ids.flatMap(id => {
          const item = entities[id];
          const page = pagesById.get(id);
          const title = item?.labels?.en?.value || page?.title;
          const game = page || item?.claims?.P31?.some(claim => claim.mainsnak?.datavalue?.value?.id === 'Q7889');
          if (!game || !title || !titleWords(title).includes(query)) return [];
          const art = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(page?.thumbnail?.source || '') ? page.thumbnail.source : '';
          const platforms = new Set((item?.claims?.P400 || []).map(claim => claim.mainsnak?.datavalue?.value?.id).filter(id => entityId.test(id)));
          return [...platforms].map(platform => ({ id: id + ':' + platform, title, platform, art }));
        });
        const platformIds = [...new Set(candidates.map(item => item.platform))];
        const batches = [];
        for (let i = 0; i < platformIds.length; i += 50) batches.push(platformIds.slice(i, i + 50));
        const labels = Object.assign({}, ...(await Promise.all(batches.map(batch =>
          wikidata({ action: 'wbgetentities', ids: batch.join('|'), props: 'labels', languages: 'en', languagefallback: '1' })
        ))).map(result => result.entities));
        versions = candidates.flatMap(item => {
          const platform = labels[item.platform]?.labels?.en?.value;
          return platform ? [{ ...item, platform }] : [];
        });
      } catch (error) {
        if (!steamGames.length) throw error;
      }
    }
    if ([pages, matches, steam].every(result => result.status === 'rejected')) throw new Error('The online catalogs are temporarily unavailable.');
    const pc = /^(?:PC|Microsoft Windows|Windows)$/i;
    for (const item of steamGames) {
      if (!versions.some(other => titleWords(other.title) === titleWords(item.title) && pc.test(other.platform))) versions.push(item);
    }
    return versions.sort((a, b) => {
      const rank = item => titleWords(item.title) === query ? 0 : titleWords(item.title).startsWith(query) ? 1 : 2;
      return rank(a) - rank(b);
    }).slice(0, 100);
  }

  function searchReleases(title) {
    const cached = releaseSearchCache.get(title);
    if (cached && Date.now() - cached.time < 600000) return cached.result;
    const result = (async () => {
      const cacheFile = path.join(dir, 'release-' + createHash('sha256').update(title).digest('hex').slice(0, 24) + '.json');
      const stored = await fs.readFile(cacheFile, 'utf8').then(JSON.parse).catch(() => null);
      if (stored?.data && Date.now() - stored.time < 86400000) return stored.data;
      const phrase = 'release:"' + title + '"';
      const queries = [
        { query: phrase + ' AND status:official', limit: '50' },
        { query: phrase, limit: '35' },
        { query: 'status:official AND ' + phrase, limit: '40' }
      ];
      for (const query of queries) {
        const params = new URLSearchParams({ query: query.query, fmt: 'json', limit: query.limit });
        const wait = Math.max(0, lastMusicBrainz + (query === queries[0] ? 1100 : 2000) - Date.now());
        lastMusicBrainz = Date.now() + wait;
        if (wait) await new Promise(resolve => setTimeout(resolve, wait));
        const response = await fetch('https://musicbrainz.org/ws/2/release?' + params, {
          signal: AbortSignal.timeout(8000), headers: { 'User-Agent': userAgent }
        }).catch(() => null);
        if (response?.ok) {
          const data = await response.json();
          if (!Array.isArray(data.releases)) continue;
          await fs.writeFile(cacheFile, JSON.stringify({ time: Date.now(), data })).catch(() => {});
          return data;
        }
        if (response && ![429, 502, 503, 504].includes(response.status)) break;
        await response?.body?.cancel();
      }
      if (stored?.data) return stored.data;
      throw new Error('MusicBrainz is temporarily unavailable.');
    })();
    releaseSearchCache.set(title, { time: Date.now(), result });
    result.catch(() => { if (releaseSearchCache.get(title)?.result === result) releaseSearchCache.delete(title); });
    if (releaseSearchCache.size > 40) releaseSearchCache.delete(releaseSearchCache.keys().next().value);
    return result;
  }

  async function vinyl(game, album, allCovers = false) {
    try {
      const queryTitle = game.title.replace(/["\\]/g, ' ');
      const result = await searchReleases(queryTitle);
      const matchWords = value => titleWords(value).replace(/([a-z]) (\d)/g, "$1$2");
      const gameWords = matchWords(game.title);
      const albumWords = matchWords(album.title);
      const onVinyl = release => (release.media || []).some(medium => /vinyl/i.test(medium.format || ''));
      const matches = (result.releases || []).filter(item => {
        const title = matchWords(item.title);
        return releaseId.test(item.id) && (!item.status || item.status.toLowerCase() === 'official') &&
          (title === albumWords || (' ' + title + ' ').includes(' ' + gameWords + ' ') && /soundtrack|original (?:game )?score|game music/i.test(title));
      }).sort((a, b) => Number(onVinyl(b)) - Number(onVinyl(a)) || Number(titleWords(b.title) === albumWords) - Number(titleWords(a.title) === albumWords));
      let cover = '', disc = '', source = '';
      const candidates = [];
      for (let i = 0; i < Math.min(12, matches.length); i += 4) {
        const batch = await Promise.all(matches.slice(i, Math.min(i + 4, 12)).map(async release => {
          const url = 'https://coverartarchive.org/release/' + release.id;
          const art = await archiveJson(url).catch(() => null);
          return { release, url, images: (art?.images || []).filter(item => item.approved !== false) };
        }));
        for (const { release, url, images } of batch) {
          const sizes = item => item ? [item.thumbnails?.['500'], item.thumbnails?.['250'], item.thumbnails?.['1200'], item.image].filter(Boolean) : [];
          const front = sizes(images.find(item => item.front || item.types?.includes('Front')));
          const medium = onVinyl(release) ? sizes(images.find(item => item.types?.includes('Medium'))) : [];
          if (medium.length && !disc) disc = medium[0];
          if (front.length) candidates.push({ url: front[0], thumb: front[1], alternatives: front.slice(1), source: 'Cover Art Archive',
            title: [release.title, release.date, (release.media || []).map(item => item.format).filter(Boolean).join(' / ')].filter(Boolean).join(' / ') });
          if (front.length && !cover) { cover = front[0]; source = url; }
        }
        if (cover && (!allCovers || candidates.length >= 6)) break;
      }
      if (!cover || allCovers) {
        const groups = new Map();
        for (const release of matches) {
          const id = release['release-group']?.id;
          if (releaseId.test(id) && !groups.has(id)) groups.set(id, release.title);
        }
        const additions = await Promise.all([...groups].slice(0, 4).map(async ([id, title]) => {
          const url = 'https://coverartarchive.org/release-group/' + id;
          const art = await archiveJson(url).catch(() => null);
          const front = art?.images?.find(item => item.approved !== false && (item.front || item.types?.includes('Front')));
          const sizes = front ? [front.thumbnails?.['500'], front.thumbnails?.['250'], front.image].filter(Boolean) : [];
          return sizes.length ? { url: sizes[0], thumb: sizes[1], alternatives: sizes.slice(1), source: 'Cover Art Archive', title } : null;
        }));
        for (const addition of additions) {
          if (addition && !candidates.some(candidate => candidate.url === addition.url)) candidates.push(addition);
        }
      }
      return { cover: cover || candidates[0]?.url, disc, source, candidates };
    } catch { return { unavailable: true }; }
  }

  async function download(value, key, part, fit) {
    if (!value) return '';
    try {
      const url = new URL(value);
      const isArchive = archiveHost.test(url.hostname);
      const signal = AbortSignal.timeout(isArchive ? 12000 : 5000);
      if (!isArchive && (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !/^(?:i\d*\.ytimg\.com|lh3\.googleusercontent\.com|cdn\d*\.steamgriddb\.com|images\.launchbox-app\.com|(?:thumb|upload)\.wikimedia\.org|(?:shared|cdn)\.(?:akamai|cloudflare|fastly)\.steamstatic\.com)$/.test(url.hostname))) return '';
      const response = isArchive ? await fromArchive(url.href, signal, 'image/*') : await fetch(url.href, { redirect: 'error', signal });
      if (!response?.ok || !response.body) return '';
      const reader = response.body.getReader();
      const chunks = [];
      let bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 8_000_000) { await reader.cancel(); return ''; }
        chunks.push(value);
      }
      const buffer = Buffer.concat(chunks);
      if (!isImageBuf(buffer)) return '';
      let decoded = image(buffer);
      if (decoded.isEmpty()) return '';
      const { width, height } = decoded.getSize();
      if (fit === 'square-only' && width !== height) return '';
      if (fit === 'crop-square') {
        const side = Math.min(width, height);
        if (width !== height) decoded = decoded.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side });
      }
      const size = decoded.getSize();
      const resized = Math.max(size.width, size.height) > 800 ? decoded.resize(size.width >= size.height ? { width: 800 } : { height: 800 }) : decoded;
      const name = key + '-' + part + '.png';
      await fs.writeFile(path.join(dir, name), resized.toPNG());
      return name;
    } catch {}
    return '';
  }

  async function read() {
    try { return JSON.parse(await fs.readFile(index, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  function validArtName(key, part, name) {
    return /^[a-f0-9]{32}$/.test(key) && typeof name === 'string' &&
      (name === key + '-' + part + '.png' || part === 'cover' && name.startsWith(key + '-cover-') && /^[a-f0-9]{16}\.png$/.test(name.slice(key.length + 7)));
  }
  function view(album) {
    const url = (part, name) => validArtName(album.key, part, name) ? fileUrl(path.join(dir, name)) : '';
    return { ...album, cover: url('cover', album.cover), disc: url('disc', album.disc) };
  }
  async function write(list) {
    const tmp = index + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(list, null, 2), 'utf8');
    await fs.rename(tmp, index);
  }
  function mutate(action) {
    const operation = writes.then(action);
    writes = operation.catch(() => {});
    return operation;
  }
  function remove(key) {
    return mutate(async () => {
      if (!/^[a-f0-9]{32}$/.test(key)) throw new Error('Invalid soundtrack.');
      const list = await read();
      const removed = list.find(album => album.key === key);
      if (!removed) return;
      await write(list.filter(album => album.key !== key));
      await Promise.all(['disc', 'cover'].map(part => validArtName(key, part, removed[part]) ? fs.rm(path.join(dir, removed[part]), { force: true }).catch(() => {}) : null));
    });
  }
  async function downloadChoice(choice, key, part) {
    const fit = choice.source === 'SteamGridDB' ? 'square-only' : choice.source === 'LaunchBox' ? 'crop-square' : undefined;
    for (const url of new Set([choice.url, choice.thumb, ...(choice.alternatives || [])].filter(Boolean))) {
      const saved = await download(url, key, part, fit);
      if (saved) return saved;
    }
    return '';
  }
  const COVER_VERSION = 1;
  async function chooseArt(album) {
    const { game, key } = album;
    const art = await vinyl(game, album);
    const discJob = album.disc ? Promise.resolve(album.disc) : download(art.disc, key, 'disc');
    let cover = album.officialCover ? album.cover : '';
    for (const choice of art.candidates || []) {
      if (cover) break;
      cover = await downloadChoice(choice, key, 'cover');
    }
    let source = cover ? 'Cover Art Archive' : '';
    if (!cover) {
      try {
        for await (const candidate of gameArt(game)) {
          cover = await downloadChoice(candidate, key, 'cover');
          if (cover) { source = candidate.source; break; }
        }
      } catch {}
    }
    const youtubeCover = album.youtubeCover ||
      (album.tracks[0] ? 'https://i.ytimg.com/vi/' + album.tracks[0].id + '/hqdefault.jpg' : '');
    if (!cover) {
      cover = await download(youtubeCover, key, 'cover');
      if (cover) source = 'YouTube';
    }
    return { cover: cover || album.cover || '', disc: await discJob, youtubeCover,
      artworkSource: source || album.artworkSource || '', officialCover: source === 'Cover Art Archive',
      coverVersion: cover || album.cover ? COVER_VERSION : 0 };
  }
  function refreshArt(key) {
    return mutate(async () => {
      const list = await read();
      const album = list.find(item => item.key === key);
      if (!album) return null;
      if (album.coverPinned || album.coverVersion === COVER_VERSION || album.officialCover === true) return view(album);
      if (!album.youtubeCover) album.youtubeCover = await soundtrack.album(album.id).then(value => value.cover).catch(() => '');
      Object.assign(album, await chooseArt(album));
      await write(list);
      return view(album);
    });
  }
  function add(gameData, id) {
    const game = { id: clean(gameData?.id), title: clean(gameData?.title), platform: clean(gameData?.platform) };
    return mutate(async () => {
      if (!game.id || !game.title || !game.platform) throw new Error('Choose a game and platform first.');
      const album = await soundtrack.album(id);
      if (!album.tracks.length) throw new Error('This soundtrack has no available tracks.');
      const key = createHash('sha256').update(JSON.stringify([game.id, game.platform, album.id])).digest('hex').slice(0, 32);
      const list = await read();
      const existing = list.find(item => item.key === key || (game.id.startsWith('local:') && item.game?.id === game.id));
      if (existing) return view(existing);
      await fs.mkdir(dir, { recursive: true });
      const saved = { ...album, key, game, cover: '', youtubeCover: album.cover };
      Object.assign(saved, await chooseArt(saved));
      await write([saved, ...list]);
      return view(saved);
    });
  }
  const candidateCache = new Map();
  async function coverChoices(key) {
    const album = (await read()).find(item => item.key === key);
    if (!album) throw new Error('This soundtrack is no longer in the library.');
    const { game } = album;
    const wikiParams = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', titles: game.title,
      redirects: '1', prop: 'pageimages', piprop: 'thumbnail', pilicense: 'any', pithumbsize: '400' });
    const [release, collections, wiki, steam] = await Promise.allSettled([
      vinyl(game, album, true),
      (async () => { const images = []; for await (const candidate of gameArt(game, { manual: true })) images.push(candidate); return images; })(),
      json('https://en.wikipedia.org/w/api.php?' + wikiParams),
      json('https://store.steampowered.com/api/storesearch/?' + new URLSearchParams({ term: game.title, l: 'english', cc: 'US' }))
    ]);
    const wikipedia = wiki.value?.query?.pages?.[0]?.thumbnail?.source;
    const steamGame = (steam.value?.items || []).find(item => item.type === 'app' && titleWords(item.name) === titleWords(game.title));
    const steamImage = Number.isSafeInteger(steamGame?.id) ? 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/' + steamGame.id + '/library_600x900.jpg' : '';
    const choices = [
      ...(release.value?.candidates || []), ...(collections.value || []),
      { url: wikipedia, source: 'Wikipedia', title: game.title },
      { url: steamImage, source: 'Steam Store', title: game.title },
      { url: album.youtubeCover, source: 'YouTube', title: 'Playlist artwork' },
      ...album.tracks.slice(0, 4).map(track => ({
        url: 'https://i.ytimg.com/vi/' + track.id + '/hqdefault.jpg', source: 'YouTube', title: track.title
      }))
    ];
    const items = new Map();
    for (const candidate of choices) {
      if (!candidate.url) continue;
      const https = value => value?.replace(/^http:\/\//, 'https://');
      const url = https(candidate.url);
      const id = createHash('sha256').update(url).digest('hex').slice(0, 16);
      if (!items.has(id)) items.set(id, { ...candidate, id, url, thumb: https(candidate.thumb), title: candidate.title || game.title });
    }
    candidateCache.delete(key);
    candidateCache.set(key, items);
    if (candidateCache.size > 12) candidateCache.delete(candidateCache.keys().next().value);
    return { choices: [...items.values()], archiveUnavailable: !!release.value?.unavailable };
  }
  function applyCover(key, id) {
    const choice = candidateCache.get(key)?.get(id);
    if (!choice) throw new Error('This cover is no longer available. Open the picker again.');
    return mutate(async () => {
      const list = await read();
      const album = list.find(item => item.key === key);
      if (!album) throw new Error('This soundtrack is no longer in the library.');
      const previous = album.cover;
      const cover = await downloadChoice(choice, key, 'cover-' + id);
      if (!cover) throw new Error('Could not download this cover. Try another option.');
      Object.assign(album, { cover, artworkSource: choice.source, coverPinned: true,
        officialCover: choice.source === 'Cover Art Archive' });
      await write(list);
      if (previous !== cover && validArtName(key, 'cover', previous)) await fs.rm(path.join(dir, previous), { force: true }).catch(() => {});
      return view(album);
    });
  }
  return { games, list: async () => (await read()).map(view), add, remove, refreshArt, coverChoices, applyCover };
}
module.exports = { create };
