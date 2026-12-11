// From Game Library + by elfunas1143 (https://github.com/elfunas1143/game-library-plus, GPL-3.0), itself based on Boxshelf.
const yt = require('./ytclips');
const PLAYLIST = /^(?:PL|OLAK5uy_)[\w-]{10,90}$/;
const MUSIC_ALBUM = /^MPREb_[\w-]{8,40}$/;
const VIDEO = /^[\w-]{11}$/;
const TRACK_LIMIT = 1000;
const cache = new Map();
const clean = value => typeof value === 'string' ? value.trim().slice(0, 180) : '';
function artwork(item) {
  const thumbs = item.thumbnails || [];
  const candidates = thumbs.filter(t => t.width >= 400 && t.width <= 800).map(t => t.url)
    .concat([...thumbs].reverse().map(t => t.url), item.thumbnail || '');
  return candidates.find(url => typeof url === 'string' && /^https:\/\/(?:i(?:\d+)?\.ytimg\.com|lh3\.googleusercontent\.com)\//.test(url)) || '';
}
function metadata(url, size) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.at < 3600000) return cached.result;
  const result = yt.soundtrackMetadata(url, size);
  cache.set(url, { at: Date.now(), result });
  result.catch(() => { if (cache.get(url)?.result === result) cache.delete(url); });
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return result;
}
function playlistId(value) {
  if (PLAYLIST.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && /^(?:(?:www|music|m)\.)?youtube\.com$/.test(url.hostname)) {
      const id = url.searchParams.get('list') || '';
      if (PLAYLIST.test(id)) return id;
    }
  } catch {}
  return '';
}
function musicAlbumId(value) {
  if (MUSIC_ALBUM.test(value)) return value;
  try {
    const url = new URL(value);
    const id = url.pathname.split('/')[2] || '';
    if (url.protocol === 'https:' && url.hostname === 'music.youtube.com' && url.pathname.startsWith('/browse/') && MUSIC_ALBUM.test(id)) return id;
  } catch {}
  return '';
}
async function search(value, platform) {
  const title = clean(value);
  if (!title) return [];
  const query = [title, clean(platform), 'original soundtrack'].filter(Boolean).join(' ');
  const params = new URLSearchParams({ search_query: query, sp: 'EgIQAw%3D%3D' });
  const data = await metadata('https://www.youtube.com/results?' + params, 18);
  const seen = new Set();
  return (data.entries || []).flatMap(entry => {
    const id = playlistId(entry.url) || playlistId(entry.id);
    if (!id || !entry.title || seen.has(id)) return [];
    seen.add(id);
    return [{ id, title: entry.title, artist: entry.channel || entry.uploader || '', cover: artwork(entry), source: 'YouTube playlist' }];
  });
}
const words = title => (title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
async function official(value) {
  const title = clean(value);
  if (!title) return [];
  const lookup = 'https://music.youtube.com/search?' + new URLSearchParams({ q: title + ' soundtrack' }) + '#albums';
  const results = await metadata(lookup, 4);
  const ids = (results.entries || []).map(r => musicAlbumId(r.id)).filter(Boolean).slice(0, 2);
  for (const id of ids) {
    const entry = await metadata('https://music.youtube.com/browse/' + id, 1).catch(() => null);
    if (!entry || !entry.title || !PLAYLIST.test(entry.id)) continue;
    const matches = new Set(words(entry.title));
    if (!words(title).every(word => matches.has(word))) continue;
    return [{ id: entry.id, title: entry.title.replace(/^Album - /, ''), cover: artwork(entry), source: 'YouTube Music album' }];
  }
  return [];
}
async function album(value) {
  const id = playlistId(clean(value));
  const music = musicAlbumId(clean(value));
  if (!id && !music) throw new Error('Enter a public YouTube playlist or YouTube Music album URL.');
  const data = await metadata(id ? 'https://www.youtube.com/playlist?list=' + id : 'https://music.youtube.com/browse/' + music, TRACK_LIMIT);
  const entries = data.entries || [];
  return {
    id: id || data.id, title: (data.title || 'Soundtrack').replace(/^Album - /, ''), artist: data.channel || data.uploader || '', cover: artwork(data),
    limited: data.playlist_count > TRACK_LIMIT || entries.length === TRACK_LIMIT,
    tracks: entries.filter(t => t && VIDEO.test(t.id) && t.title && !/^\[(?:deleted|private) video\]$/i.test(t.title))
      .map(t => ({ id: t.id, title: t.title, length: Math.max(0, Number(t.duration) || 0) }))
  };
}
module.exports = { search, official, album, VIDEO };
