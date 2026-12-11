// From Game Library + by elfunas1143 (https://github.com/elfunas1143/game-library-plus, GPL-3.0), itself based on Boxshelf.
(() => {
  let dialog, currentAlbum, revision = 0, generation, polling, trackIndex = -1;
  let order = [], shuffle = false, repeat = 'off', volume = 70, lastState = null, inFlight = false;
  let repeatCount = Infinity, trackPlays = 0;
  let games = [], selected, debounce, previousFocus, previousStep, sourceMode, gameQuery, keyboardInput;
  let padDirection = "", padNext = 0;
  let savedGames = new Set();
  let albumsByKey = new Map(), visibleContext, playingContext, playingEntry, playingFromQueue;
  let manualPlaylist, shelfPreviewTimer, shelfPreviewCard;
  const shelfArt = new WeakMap();
  let collectionDeckKey, previewEntry, recordMotion, changingRecord = false;
  let contextCursor = -1, playHistory = [], playbackRevision = 0, resumeSeek, resumeSavedAt = 0;
  const api = window.trustyshelf;
  const find = selector => dialog.querySelector(selector);
  const node = (tag, text, cls) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  const button = (text, action, cls) => {
    const element = node('button', text, cls);
    element.type = 'button';
    element.onclick = action;
    return element;
  };
  const status = text => { find('.ost-status').textContent = text; };
  const current = token => !dialog.hidden && token === revision;
  const paths = {
    previous: 'M5 5v14m14-14L8 12l11 7z', back: 'M11 5 4 12l7 7m8-14-7 7 7 7', play: 'M8 4l13 8-13 8z',
    pause: 'M9 5v14m6-14v14', forward: 'm5 5 7 7-7 7m8-14 7 7-7 7', next: 'm5 5 11 7-11 7zM19 5v14',
    shuffle: 'M3 6h3l12 12h3m-4-4 4 4-4 4M3 18h3l12-12h3m-4-4 4 4-4 4',
    repeat: 'm16 2 4 4-4 4M4 10V8a2 2 0 0 1 2-2h14M8 22l-4-4 4-4m12 0v2a2 2 0 0 1-2 2H4',
    count: 'M3 12c0-5 6-5 9 0s9 5 9 0-6-5-9 0-9 5-9 0z',
    up: 'm6 14 6-6 6 6', down: 'm6 10 6 6 6-6', remove: 'M6 6l12 12M18 6 6 18', favorite: 'M12 20 4 12a5 5 0 0 1 8-6 5 5 0 0 1 8 6z', playlist: 'M3 6h12M3 12h12M3 18h8m6-4v8m-4-4h8', queue: 'M3 5h14M3 10h14M3 15h8m4-2 6 4-6 4z',
    volume: 'M3 9v6h4l5 4V5L7 9zm13 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12', video: 'M3 5h18v14H3zM10 9l5 3-5 3z'
  };

  const COLLECTION_KEY = 'trustyshelf.soundtracks.collection.v1';
  function readCollection() {
    try { return JSON.parse(localStorage.getItem(COLLECTION_KEY)) || {}; }
    catch { return {}; }
  }
  const collection = { playlists: [], queue: [], resume: null, ...readCollection() };
  function saveCollection() {
    try { localStorage.setItem(COLLECTION_KEY, JSON.stringify(collection)); }
    catch {}
  }
  const sameTrack = (a, b) => a?.album === b?.album && a?.video === b?.video;
  const refOf = (album, track) => ({ album: album.key, video: track.id });
  function resolveTrack(ref) {
    const album = albumsByKey.get(ref?.album);
    const track = album?.tracks.find(item => item.id === ref.video);
    return track ? { album, track } : null;
  }
  function refsFor(context) {
    if (context?.type === 'album') {
      const album = albumsByKey.get(context.key);
      return album?.tracks.map(track => refOf(album, track)) || [];
    }
    if (context?.type === 'playlist') return collection.playlists.find(list => list.id === context.key)?.tracks || [];
    return [];
  }
  function saveResume(position = lastState?.time ?? resumeSeek ?? 0) {
    if (!playingEntry) return;
    collection.resume = { entry: playingEntry, context: playingContext, cursor: contextCursor, position,
      view: visibleContext?.type === 'playlist' || visibleContext?.type === 'queue' ? visibleContext : null,
      fromQueue: playingFromQueue, history: playHistory.slice(-50), order: order.slice(), shuffle, repeat };
    saveCollection();
  }
  function squareAction(title, action, glyph) {
    const card = recordCard({ title }, action);
    const art = card.querySelector('.ost-cover');
    art.replaceChildren(node('span', glyph, 'ost-collection-glyph'));
    return card;
  }

  function playlistArt(container, list) {
    const albums = new Map();
    for (const ref of list.tracks) {
      const album = albumsByKey.get(ref.album);
      if (album) albums.set(album.key, album);
      if (albums.size === 4) break;
    }
    if (albums.size) {
      const mosaic = node('span', '', 'ost-playlist-mosaic');
      mosaic.dataset.tiles = albums.size;
      for (const album of albums.values()) {
        const tile = node('span', '', 'ost-playlist-tile');
        tile.append(node('span', '\u266b', 'ost-playlist-placeholder'));
        if (album.cover) {
          const art = node('span', '', 'ost-playlist-tile-image');
          setArtwork(art, album.cover);
          tile.append(art);
        }
        mosaic.append(tile);
      }
      container.replaceChildren(mosaic);
    }
    if (list.customCover) api.soundtrackPlaylistCover(list.id, 'read').then(url => {
      if (url && container.isConnected) setArtwork(container, url);
    }).catch(() => {});
  }
  function updatePlaylistTracks(list, context, change, focus) {
    change();
    if (playingContext?.type === 'playlist' && playingContext.key === list.id) {
      contextCursor = list.tracks.findIndex(ref => sameTrack(ref, playingEntry));
      playHistory = [];
      makeOrder(contextCursor);
      saveResume();
    } else if (collection.resume?.context?.type === 'playlist' && collection.resume.context.key === list.id) {
      const saved = collection.resume;
      saved.cursor = list.tracks.findIndex(ref => sameTrack(ref, saved.entry));
      saved.order = list.tracks.map((_, index) => index);
      saved.history = [];
    }
    saveCollection();
    showCollection(context, false, focus);
  }
  function playlistOptions(list, context) {
    const menu = openActionPopup('Playlist options');
    const actions = node('div', '', 'ost-playlist-choices');
    const changeCover = button('Choose cover image', async () => {
      changeCover.disabled = true;
      try {
        const url = await api.soundtrackPlaylistCover(list.id, 'choose');
        if (!url) return;
        list.customCover = true;
        saveCollection();
        menu.close();
        if (visibleContext === context) showCollection(context);
      } catch (error) {
        if (menu.popup.isConnected) menu.popup.append(node('p', error.message));
      } finally { changeCover.disabled = false; }
    });
    actions.append(changeCover);
    if (list.customCover) actions.append(button('Use automatic cover', async () => {
      try {
        await api.soundtrackPlaylistCover(list.id, 'remove');
        delete list.customCover;
        saveCollection();
        menu.close();
        if (visibleContext === context) showCollection(context);
      } catch (error) { if (menu.popup.isConnected) menu.popup.append(node('p', error.message)); }
    }));
    actions.append(
      button('Rename playlist', () => { menu.close(); promptPlaylist(null, () => showCollection(context), list); }),
      button('Delete playlist', () => {
        menu.close();
        const confirmation = openActionPopup('Delete this playlist?');
        confirmation.popup.append(node('p', list.name));
        const deletePlaylist = button('Delete playlist', () => {
          collection.playlists = collection.playlists.filter(item => item !== list);
          if (manualPlaylist === list.id) manualPlaylist = null;
          if (playingContext?.type === 'playlist' && playingContext.key === list.id && playingEntry) {
            const albumContext = { type: 'album', key: playingEntry.album };
            startContext(albumContext, refsFor(albumContext).findIndex(ref => sameTrack(ref, playingEntry)));
          }
          if (collection.resume?.view?.key === list.id) collection.resume.view = null;
          if (collection.resume?.context?.type === 'playlist' && collection.resume.context.key === list.id) {
            const saved = collection.resume;
            saved.context = { type: 'album', key: saved.entry.album };
            const refs = refsFor(saved.context);
            saved.cursor = refs.findIndex(ref => sameTrack(ref, saved.entry));
            saved.order = refs.map((_, index) => index);
            saved.history = [];
          }
          saveCollection();
          if (list.customCover) api.soundtrackPlaylistCover(list.id, 'remove').catch(() => {});
          confirmation.close();
          playlists();
          saveResume();
        }, 'ost-danger');
        confirmation.popup.append(deletePlaylist);
      })
    );
    menu.popup.append(actions);
  }
  function playlistSort(list, context) {
    const menu = openActionPopup('Order tracks');
    const choices = node('div', '', 'ost-playlist-choices');
    choices.append(button('Reorder manually', () => {
      manualSnapshot = list.tracks.slice();
      manualPlaylist = list.id;
      menu.close();
      showCollection(context);
    }));
    const alphabet = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    const compare = (a, b) => alphabet.compare(a || '', b || '');
    const byTitle = (a, b) => compare(a?.track.title, b?.track.title);
    const byAlbum = (a, b) => compare(a?.album.title, b?.album.title) || byTitle(a, b);
    const byDuration = (a, b, direction) => {
      const x = a?.track.length || 0, y = b?.track.length || 0;
      return Number(!x) - Number(!y) || direction * (x - y) || byTitle(a, b);
    };
    for (const [label, sort] of [
      ['Track title (A–Z)', byTitle], ['Album title (A–Z)', byAlbum],
      ['Duration (shortest first)', (a, b) => byDuration(a, b, 1)],
      ['Duration (longest first)', (a, b) => byDuration(a, b, -1)]
    ]) {
      choices.append(button(label, () => {
        manualPlaylist = null;
        menu.close();
        updatePlaylistTracks(list, context, () => list.tracks.sort((a, b) => sort(resolveTrack(a), resolveTrack(b))));
      }));
    }
    menu.popup.append(choices);
  }


  let viewKey = '', undoTimer, undoAction, manualSnapshot, dragTrack, grabbed;
  const viewFocus = new Map();
  function focusables(scope) {
    return [...scope.querySelectorAll('button,input,select,[tabindex="0"]')].filter(el => !el.disabled && el.getClientRects().length);
  }
  function placeFocus(el) {
    if (!el) return;
    el.focus({ preventScroll: true });
    const row = el.closest('.ost-collection-track') || el;
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function restoreViewFocus(fallback) {
    const identifier = viewFocus.get(viewKey);
    const saved = identifier && focusables(dialog).find(el => el.dataset.ostFocus === identifier);
    placeFocus(saved || fallback);
  }
  function moveFocus(scope, active, horizontal, vertical) {
    const controls = focusables(scope);
    if (scope === dialog && dialog.classList.contains('ost-shelf') && vertical && active?.matches('.ost-record')) {
      const cards = [...find('.ost-records').children].filter(el => !el.hidden);
      const next = cards[cards.indexOf(active) + vertical];
      if (next) { selectRecord(next); placeFocus(next); }
      else if (vertical < 0) {
        placeFocus(find('.ost-nav button:not([hidden])'));
        find('.ost-scroll').scrollTop = 0;
      } else {
        const scroll = find('.ost-scroll');
        scroll.scrollTop = scroll.scrollHeight;
      }
      return;
    }
    const rect = active?.getBoundingClientRect();
    if (!rect || !controls.includes(active)) { placeFocus(controls[0]); return; }
    let next, best = Infinity;
    for (const el of controls) {
      if (el === active) continue;
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - rect.left - rect.width / 2;
      const dy = r.top + r.height / 2 - rect.top - rect.height / 2;
      const forward = dx * horizontal + dy * vertical;
      if (forward <= 5) continue;
      const rank = forward + 3 * Math.abs(dx * vertical + dy * horizontal);
      if (rank < best) { best = rank; next = el; }
    }
    if (next) placeFocus(next);
    else if (scope === dialog && vertical) {
      const scroll = find('.ost-scroll');
      scroll.scrollTop = vertical < 0 ? 0 : scroll.scrollHeight;
    }
  }
  function modalScope() {
    return find('.ost-cover-confirm[open]') || find('.ost-cover-picker[open]') || dialog;
  }
  function showUndo(message, undo) {
    clearTimeout(undoTimer);
    undoAction = undo;
    const bar = find('.ost-undo');
    bar.querySelector('span').textContent = message;
    bar.hidden = false;
    undoTimer = setTimeout(clearUndo, 8000);
  }
  function clearUndo() {
    clearTimeout(undoTimer);
    undoAction = null;
    find('.ost-undo').hidden = true;
  }
  function queueChanged(context, message, undo) {
    saveCollection();
    showCollection(context);
    if (undo) showUndo(message, () => { undo(); queueChanged(context); });
  }
  function playPlaylist(list, context, random) {
    const available = list.tracks.map((ref,index) => resolveTrack(ref) ? index : -1).filter(index => index >= 0);
    if (!available.length) return;
    shuffle = random;
    const start = random ? available[Math.floor(Math.random() * available.length)] : available[0];
    startContext(context, start);
    playEntry(list.tracks[start], { history: false });
  }
  function queueOverview(context) {
    const header = node('div', '', 'ost-queue-overview');
    const item = resolveTrack(playingEntry);
    header.append(node('h4', 'Now playing'), node('p', item ? item.track.title + ' / ' + item.album.title : 'Nothing is playing.', 'ost-queue-current'));
    const actions = node('div', '', 'ost-album-actions');
    const clear = button('Clear queue', () => {
      const removed = collection.queue.splice(0);
      queueChanged(context, 'Queue cleared.', () => collection.queue.unshift(...removed));
    });
    const random = button('Shuffle queue', () => {
      const before = collection.queue.slice();
      for (let i = collection.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [collection.queue[i], collection.queue[j]] = [collection.queue[j], collection.queue[i]];
      }
      queueChanged(context, 'Queue shuffled.', () => {
        const pending = collection.queue.slice();
        const restored = before.filter(ref => {
          const index = pending.indexOf(ref);
          if (index < 0) return false;
          pending.splice(index, 1);
          return true;
        });
        collection.queue = [...restored, ...pending];
      });
    });
    const save = button('Save as playlist', () => promptPlaylist(collection.queue.filter(resolveTrack), () => showCollection(context)));
    clear.disabled = save.disabled = !collection.queue.some(resolveTrack);
    random.disabled = collection.queue.length < 2;
    actions.append(clear, random, save);
    header.append(actions, node('h4', 'Next up'));
    return header;
  }
  function applyShelfSearch() {
    const query = find('#ost-shelf-filter').value.toLocaleLowerCase().trim();
    const records = [...find('.ost-records').children];
    for (const card of records) card.hidden = !!card.dataset.ostSearch && !card.dataset.ostSearch.toLocaleLowerCase().includes(query);
    const results = records.filter(card => card.dataset.ostSearch && !card.hidden);
    const message = find('.ost-shelf-filter-status');
    message.textContent = query && !results.length ? 'No matches.' : '';
    if (records.some(card => card.hidden && card.getAttribute('aria-current') === 'true')) {
      clearShelfPreview();
      for (const card of records) card.removeAttribute('aria-current');
    }
  }
  function orderedCollection(items, mode, newestFirst) {
    if (mode === 'az' || mode === 'za') {
      const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
      return [...items].sort((a, b) => (mode === 'az' ? 1 : -1) * collator.compare(a.title || a.name, b.title || b.name));
    }
    return (mode === 'recent') === newestFirst ? items : [...items].reverse();
  }
  function showCollectionOrder() {
    const playlistView = find('#ost-title').textContent === 'My Playlist';
    const property = playlistView ? 'playlistSort' : 'albumSort';
    const menu = openActionPopup(playlistView ? 'Order playlists' : 'Order albums');
    const group = node('div', '', 'ost-playlist-choices');
    for (const [mode, label] of [['recent', 'Newest first'], ['old', 'Oldest first'], ['az', 'Title (A-Z)'], ['za', 'Title (Z-A)']]) {
      const choice = button(label, () => {
        collection[property] = mode;
        saveCollection();
        menu.close();
        if (playlistView) playlists();
        else browse();
      });
      choice.setAttribute('aria-pressed', String((collection[property] || (playlistView ? 'old' : 'recent')) === mode));
      group.append(choice);
    }
    menu.popup.append(group);
  }
  function clearShelfPreview() {
    clearTimeout(shelfPreviewTimer);
    shelfPreviewCard = null;
    find('.ost-shelf-preview').hidden = true;
  }
  function scheduleShelfPreview(card) {
    if (shelfPreviewCard === card) return;
    clearShelfPreview();
    const record = shelfArt.get(card);
    if (!record || !dialog.classList.contains('ost-shelf')) return;
    shelfPreviewCard = card;
    shelfPreviewTimer = setTimeout(() => {
      if (dialog.hidden || !card.isConnected || shelfPreviewCard !== card || !dialog.classList.contains('ost-shelf')) return;
      const panel = find('.ost-shelf-preview');
      const cover = node('span', '', 'ost-shelf-preview-cover');
      const vinyl = node('span', '', 'ost-vinyl ost-shelf-preview-disc');
      const album = record.album || record.playlist?.tracks.map(resolveTrack).find(Boolean)?.album;
      cover.append(node('span', '\u266b', 'ost-collection-glyph'));
      if (record.playlist) playlistArt(cover, record.playlist);
      else if (album?.cover) setArtwork(cover, album.cover);
      if (album?.disc) setArtwork(vinyl, album.disc);
      panel.replaceChildren(vinyl, cover);
      panel.hidden = false;
    }, 2500);
  }
  function playlists() {
    reset();
    stage('My Playlist', () => browse());
    dialog.classList.add('ost-shelf');
    const records = find('.ost-records');
    const create = squareAction('Create a playlist', () => promptPlaylist(null, playlists), '+');
    const favorites = collection.playlists.find(list => list.id === 'favorites');
    const userLists = orderedCollection(collection.playlists.filter(list => list.id !== 'favorites'), collection.playlistSort || 'old', false);
    create.dataset.ostFocus = 'create';
    records.append(create);
    for (const list of favorites ? [favorites, ...userLists] : userLists) {
      const card = squareAction(list.name, () => showCollection({ type: 'playlist', key: list.id }), list.id === 'favorites' ? '♥' : '♫');
      const tracks = list.tracks.filter(resolveTrack);
      const count = tracks.length;
      card.querySelector('small').textContent = count ? count + (count === 1 ? ' track' : ' tracks') : 'Empty';
      card.dataset.ostFocus = 'playlist:' + list.id;
      if (list !== favorites) card.dataset.ostSearch = list.name;
      playlistArt(card.querySelector('.ost-cover'), list);
      shelfArt.set(card, { playlist: list });
      records.append(card);
    }
    applyShelfSearch();
    restoreViewFocus(records.firstElementChild);
  }
  function showCollection(context, keepPlaying = false, focusedTrack) {
    const queue = context.type === 'queue';
    const list = queue ? null : collection.playlists.find(item => item.id === context.key);
    if (!queue && !list) { playlists(); return; }
    reset();
    stage(queue ? 'Play queue' : list.name, queue ? () => browse() : playlists);
    visibleContext = context;
    if (grabbed?.context !== context) grabbed = null;
    viewKey = context.type + ':' + (context.key || 'queue');
    const panel = find('.ost-album');
    const grid = node('div', '', 'ost-tracklist ost-collection-tracks');
    const items = queue ? collection.queue : list.tracks;
    let first, firstEntry, reorderedFocus;
    items.forEach((ref, index) => {
      const item = resolveTrack(ref);
      if (!item) return;
      const row = node('div', '', 'ost-collection-track');
      const play = button('', () => {
        if (queue) {
          const [entry] = collection.queue.splice(index, 1);
          if (playingContext?.type !== 'queue') startContext({ type: 'queue' }, -1);
          playEntry(entry, { queued: true }).then(() => { if (visibleContext === context) showCollection(context, true); });
        } else {
          startContext(context, index);
          playEntry(ref, { history: false });
        }
      }, 'ost-track');
      play.append(node('span', String(index + 1)), node('strong', item.track.title), node('small', item.album.title));
      play.dataset.album = ref.album;
      play.dataset.video = ref.video;
      play.dataset.ostFocus = 'track:' + ref.album + ':' + ref.video;
      play.title = item.track.title + ' / ' + item.album.title;
      watchTrackPreview(ref, row);
      if (sameTrack(ref, playingEntry)) play.setAttribute('aria-current', 'true');
      const removeTrack = () => {
        const at = items.indexOf(ref);
        if (at < 0) return;
        if (queue) {
          items.splice(at, 1);
          queueChanged(context, 'Track removed from queue.', () => collection.queue.splice(Math.min(at, collection.queue.length), 0, ref));
        }
        else updatePlaylistTracks(list, context, () => items.splice(at, 1));
        paintFavorites();
      };
      const remove = button('', () => {
        if (queue) { removeTrack(); return; }
        const { popup, close } = openActionPopup('Remove from playlist?');
        popup.append(node('p', item.track.title + ' / ' + list.name));
        popup.append(button('Remove track', () => { close(); removeTrack(); }, 'ost-danger'));
      }, 'ost-track-action ost-remove-track');
      if (!queue) decorate(remove, 'remove', 'Remove ' + item.track.title + ' from ' + list.name);
      else decorate(remove, 'remove', 'Remove ' + item.track.title + ' from queue');
      row.append(play, remove);
      if (!queue) {
        const enqueue = button('', () => queueTrack(ref), 'ost-track-action');
        decorate(enqueue, 'queue', 'Options for ' + item.track.title);
        row.classList.add('ost-collection-track-actions');
        row.append(enqueue);
        if (manualPlaylist === list.id) {
          remove.hidden = enqueue.hidden = true;
          row.classList.add('ost-reorder-row');
          const move = (direction, iconName, label) => {
            const control = button('', () => updatePlaylistTracks(list, context, () => {
              const at = items.indexOf(ref);
              items.splice(at, 1);
              items.splice(at + direction, 0, ref);
            }, { ref, direction }), 'ost-track-action');
            decorate(control, iconName, label + ' ' + item.track.title);
            control.disabled = direction < 0 ? index === 0 : index === items.length - 1;
            if (focusedTrack?.ref === ref && focusedTrack.direction === direction) reorderedFocus = control.disabled ? play : control;
            return control;
          };
          row.append(move(-1, 'up', 'Move up'), move(1, 'down', 'Move down'));
        }
      }
      if (queue || manualPlaylist === list?.id) {
        row.classList.add('ost-draggable-track');
        const handle = button('::', () => {
          if (grabbed?.ref === ref) { grabbed = null; handle.setAttribute('aria-pressed','false'); return; }
          grid.querySelector('.ost-grab-track[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
          grabbed = { ref, context, from: items.indexOf(ref), items, list };
          handle.setAttribute('aria-pressed', 'true');
        }, 'ost-track-action ost-grab-track');
        handle.setAttribute('aria-label', 'Grab ' + item.track.title);
        handle.title = 'Drag or press to grab';
        handle.setAttribute('aria-pressed', String(grabbed?.ref === ref));
        handle.draggable = true;
        handle.ondragstart = event => { dragTrack = { ref, items }; event.dataTransfer.setData('text/plain', 'soundtrack'); event.dataTransfer.effectAllowed = 'move'; };
        handle.ondragend = () => {
          dragTrack = null;
          grid.querySelector('.ost-drop-target')?.classList.remove('ost-drop-target');
        };
        row.ondragover = event => {
          if (dragTrack?.items !== items) return;
          event.preventDefault();
          row.classList.add('ost-drop-target');
          const region = grid.getBoundingClientRect();
          if (event.clientY < region.top + 28) grid.scrollTop -= 16;
          if (event.clientY > region.bottom - 28) grid.scrollTop += 16;
        };
        row.ondragleave = () => row.classList.remove('ost-drop-target');
        row.ondrop = event => {
          if (dragTrack?.items !== items) return;
          event.preventDefault();
          const moving = dragTrack.ref;
          dragTrack = null;
          moveCollectionEntry(items, moving, index, context, list);
        };
        row.append(handle);
        if (focusedTrack?.ref === ref && focusedTrack.direction === 0) reorderedFocus = handle;
      }
      grid.append(row);
      if (!first) { first = play; firstEntry = ref; }
    });
    panel.replaceChildren();
    if (!queue) {
      const toolbar = node('div', '', 'ost-album-actions');
      const cover = node('span', '', 'ost-cover ost-playlist-detail-art');
      cover.append(node('span', '\u266b', 'ost-playlist-placeholder'));
      playlistArt(cover, list);
      toolbar.append(cover);
      if (manualPlaylist === list.id) {
        toolbar.append(node('strong', 'Reordering tracks'));
        toolbar.append(button('Done', () => { manualPlaylist = manualSnapshot = grabbed = null; showCollection(context); }, 'ost-play-primary'));
        toolbar.append(button('Cancel', () => {
          const original = manualSnapshot;
          manualPlaylist = manualSnapshot = grabbed = null;
          updatePlaylistTracks(list, context, () => list.tracks.splice(0, list.tracks.length, ...original));
        }));
      } else {
        const valid = list.tracks.some(resolveTrack);
        const playAll = button('Play', () => playPlaylist(list, context, false), 'ost-play-primary');
        const random = button('Shuffle', () => playPlaylist(list, context, true));
        playAll.disabled = random.disabled = !valid;
        toolbar.append(playAll, random);
        if (list.id !== 'favorites') toolbar.append(button('Playlist options', () => playlistOptions(list, context)));
        toolbar.append(button('Order tracks', () => playlistSort(list, context)));
      }
      panel.append(toolbar);
    }
    if (queue) panel.append(queueOverview(context));
    else {
      const tracks = items.map(resolveTrack).filter(Boolean);
      const total = tracks.reduce((duration,item) => duration + (item.track.length || 0),0);
      panel.insertBefore(node('p', tracks.length + (tracks.length === 1 ? ' track' : ' tracks') + (total ? ' / ' + timeLabel(total) : ''), 'ost-collection-summary'), panel.firstChild);
    }
    panel.append(grid);
    if (queue && !first) panel.append(button('Browse soundtracks', () => browse()));
    if (!queue && !first) panel.append(button('Add tracks from soundtracks', () => browse()));
    panel.hidden = false;
    if (!first) status(queue ? 'The play queue is empty.' : 'Add songs to this playlist from the playback controls.');
    if (!keepPlaying && firstEntry) previewEntry = firstEntry;
    if (reorderedFocus) placeFocus(reorderedFocus);
    else restoreViewFocus(keepPlaying ? find('.ost-step-back') : first || panel.querySelector('.ost-album-actions button:not([disabled])') || find('.ost-step-back'));
    updatePlayerLayout();
    saveResume();
  }
  function moveCollectionEntry(items, entry, position, context, list) {
    const from = items.indexOf(entry);
    if (from < 0 || position < 0 || position >= items.length || from === position) return;
    const move = () => { items.splice(from, 1); items.splice(position, 0, entry); };
    if (list) updatePlaylistTracks(list, context, move, { ref: entry, direction: 0 });
    else {
      move();
      saveCollection();
      showCollection(context, false, { ref: entry, direction: 0 });
    }
  }
  function moveGrabbed(direction) {
    if (!grabbed || visibleContext !== grabbed.context) return false;
    const { ref, context, items, list } = grabbed;
    moveCollectionEntry(items, ref, items.indexOf(ref) + direction, context, list);
    return true;
  }
  function openActionPopup(title) {
    find('.ost-action-popup')?.remove();
    const popup = node('dialog', '', 'ost-cover-confirm ost-action-popup');
    const heading = node('h4', title);
    const origin = document.activeElement;
    popup.setAttribute('aria-label', title);
    popup.append(heading);
    const close = () => {
      if (popup.contains(find('.ost-keys'))) hideKeyboard();
      popup.close();
      popup.remove();
      origin?.focus({ preventScroll: true });
    };
    popup.addEventListener('cancel', event => { event.preventDefault(); close(); });
    popup.append(button('Cancel', close, 'ost-cover-cancel'));
    dialog.append(popup);
    placeCoverPicker();
    popup.showModal();
    return { popup, close };
  }
  function promptPlaylist(entry, done, existing) {
    const { popup, close } = openActionPopup(existing ? 'Rename playlist' : 'Create a playlist');
    const form = node('form', '', 'ost-playlist-form');
    const label = node('label', 'Playlist name');
    const name = node('input');
    name.type = 'text';
    name.required = true;
    name.maxLength = 70;
    name.value = existing?.name || '';
    label.append(name);
    const submit = node('button', existing ? 'Save name' : 'Create playlist');
    submit.type = 'submit';
    form.append(label, submit);
    form.onsubmit = event => {
      event.preventDefault();
      const title = name.value.trim();
      if (!title) return;
      if (existing) existing.name = title;
      else collection.playlists.push({ id: crypto.randomUUID(), name: title, tracks: Array.isArray(entry) ? [...entry] : entry ? [entry] : [] });
      saveCollection();
      close();
      done?.();
    };
    popup.append(form);
    name.focus();
  }
  function addToPlaylist(ref = playingEntry) {
    if (!ref) return;
    const { popup, close } = openActionPopup('Add to playlist');
    const choices = node('div', '', 'ost-playlist-choices');
    choices.append(button('Create a playlist', () => { close(); promptPlaylist(ref); }));
    for (const list of collection.playlists) choices.append(button(list.name, () => {
      if (!list.tracks.some(item => sameTrack(item, ref))) list.tracks.push(ref);
      saveCollection();
      paintFavorites();
      close();
    }));
    popup.append(choices);
    choices.firstElementChild.focus();
  }
  function paintFavorites() {
    const favorite = collection.playlists.find(item => item.id === 'favorites')?.tracks.some(item => sameTrack(item, playingEntry));
    find('[data-act="favorite"]').setAttribute('aria-pressed', String(!!favorite));
  }
  function toggleFavorite() {
    if (!playingEntry) return;
    let list = collection.playlists.find(item => item.id === 'favorites');
    if (!list) {
      list = { id: 'favorites', name: 'Favorites', tracks: [] };
      collection.playlists.unshift(list);
    }
    const index = list.tracks.findIndex(item => sameTrack(item, playingEntry));
    if (index < 0) list.tracks.push(playingEntry);
    else list.tracks.splice(index, 1);
    saveCollection();
    paintFavorites();
  }
  function queueTrack(ref) {
    const menu = openActionPopup('Track options');
    menu.popup.append(
      button('Play next', () => { collection.queue.unshift(ref); saveCollection(); menu.close(); }),
      button('Add to end of queue', () => { collection.queue.push(ref); saveCollection(); menu.close(); }),
      button('Add to playlist', () => { menu.close(); addToPlaylist(ref); })
    );
  }
  function startContext(context, start) {
    playingContext = context;
    contextCursor = start;
    playHistory = [];
    makeOrder(start);
  }
  function returnToPlaying(context = playingContext) {
    if (context?.type === 'playlist') showCollection(context);
    else if (context?.type === 'queue') showCollection(context);
    else {
      const album = albumsByKey.get(playingEntry?.album || context?.key);
      if (album) openAlbum(album);
    }
  }
  function continueListening() {
    if (playingEntry) { returnToPlaying(); return; }
    const saved = collection.resume;
    if (!resolveTrack(saved?.entry)) return;
    playingContext = saved.context;
    contextCursor = saved.cursor;
    playHistory = saved.history || [];
    shuffle = !!saved.shuffle;
    repeat = saved.repeat || 'off';
    order = Array.isArray(saved.order) ? saved.order : refsFor(playingContext).map((_, index) => index);
    syncPlaybackOptions();
    returnToPlaying(saved.view || playingContext);
    playEntry(saved.entry, { position: saved.position, queued: saved.fromQueue, history: false });
  }
  function updatePlayerLayout() {
    const media = find('.ost-media');
    const mini = find('.ost-mini');
    const deck = find('.ost-deck');
    const item = resolveTrack(playingEntry);
    const collectionView = visibleContext?.type === 'playlist' || visibleContext?.type === 'queue';
    const large = !!item && !!visibleContext;
    const host = large || !item ? find('.ost-media-home') : mini;
    if (media.parentElement !== host) host.append(media);
    mini.hidden = host !== mini;
    dialog.classList.toggle('ost-mini-active', host === mini);
    if (!item) { paintTrackPreview(); return; }
    if (large && !changingRecord) {
      if (collectionDeckKey !== item.album.key) setRecordArt(item.album);
      find('.ost-deck-preview').hidden = true;
    }
    if (collectionView) deck.hidden = false;
    find('.ost-controls').hidden = !large;
    find('.ost-player-dock').hidden = false;
    positionPlayerDock();
    dialog.classList.add('ost-docked');
    const queueCurrent = find('.ost-queue-current');
    if (visibleContext?.type === 'queue' && queueCurrent) queueCurrent.textContent = item.track.title + ' / ' + item.album.title;
    find('.ost-playing-album').textContent = item.album.title;
    find('.ost-now').textContent = item.track.title;
    const strip = find('.ost-mini-line');
    strip.textContent = item.track.title + ' / ' + item.album.title;
    strip.hidden = large;
    if (!changingRecord) {
      deck.classList.toggle('loaded', large);
      deck.classList.toggle('playing', large && lastState?.state === 1);
      if (!large) paintTrackPreview();
    }
    syncBounds();
  }
  function setRecordArt(album) {
    collectionDeckKey = album?.key;
    const sleeve = setSleeve(album?.cover);
    setArtwork(find('.ost-disc .ost-vinyl'), album?.disc);
    return sleeve;
  }
  function watchTrackPreview(entry, row) {
    const show = () => { previewEntry = entry; paintTrackPreview(); };
    row.addEventListener('focusin', show);
    row.addEventListener('pointerenter', show);
  }
  function paintTrackPreview() {
    if (changingRecord || !visibleContext || resolveTrack(playingEntry)) return;
    const item = resolveTrack(previewEntry || playingEntry);
    if (!item || !previewEntry) return;
    const loaded = sameTrack(previewEntry, playingEntry);
    const deck = find('.ost-deck');
    const caption = find('.ost-deck-preview');
    deck.hidden = false;
    if (collectionDeckKey !== item.album.key) setRecordArt(item.album);
    caption.textContent = item.track.title + ' / ' + item.album.title;
    caption.hidden = loaded;
    deck.classList.toggle('loaded', loaded);
    deck.classList.toggle('playing', loaded && lastState?.state === 1);
  }
  async function moveRecord(frames, duration) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    recordMotion = find('.ost-disc').animate(frames, { duration, easing: 'ease-in-out' });
    await recordMotion.finished.catch(() => {});
  }
  async function changeRecord(previous, next, token) {
    const deck = find('.ost-deck');
    changingRecord = true;
    deck.classList.add('swapping', 'loaded');
    deck.classList.remove('playing');
    find('.ost-deck-preview').hidden = true;
    setRecordArt(previous.album);
    await api.soundtrackStop().catch(() => {});
    if (token !== playbackRevision) return;
    await moveRecord([{ left: '61%', top: '50%' }, { left: '46%', top: '44%' }, { left: '28%', top: '50%' }], 560);
    if (token !== playbackRevision) return;
    deck.classList.remove('loaded');
    const cover = setRecordArt(next.album);
    if (cover) await Promise.race([cover.decode().catch(() => {}), new Promise(resolve => setTimeout(resolve, 300))]);
    if (token !== playbackRevision) return;
    await moveRecord([{ left: '28%', top: '50%' }, { left: '46%', top: '44%' }, { left: '61%', top: '50%' }], 700);
    if (token !== playbackRevision) return;
    changingRecord = false;
    deck.classList.replace('swapping', 'seated');
    deck.classList.add('loaded', 'spinning-up');
  }
  function icon(name) {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[name] + '"/></svg>';
  }
  function decorate(control, name, label, badge) {
    control.innerHTML = icon(name);
    if (badge) control.append(node('span', badge, 'ost-badge'));
    control.setAttribute('aria-label', label);
    control.title = label;
  }
  const keyboardPlayback = [
    ['k', 'play', 'Play / pause'],
    ['j', 'back', 'Back 10 sec'],
    ['l', 'forward', 'Ahead 10 sec'],
    ['p', 'previous', 'Previous track'],
    ['n', 'next', 'Next track'],
    ['f', 'favorite', 'Favorite']
  ];
  const padPlayback = [
    [2, 'sq', 'play', 'Play / pause'],
    [4, 'L1', 'previous', 'Previous track'],
    [5, 'R1', 'next', 'Next track']
  ];
  function showControlHints(usePad) {
    const bar = find('.ost-hints');
    if (bar.dataset.input === (usePad ? 'pad' : 'keyboard')) return;
    bar.dataset.input = usePad ? 'pad' : 'keyboard';
    const hints = [];
    const add = (keys, label, context = '') => {
      const item = node('span', '', 'hint ' + context);
      const caps = node('span', '', 'keys');
      for (const key of keys) {
        if (usePad) caps.insertAdjacentHTML('beforeend', Shelf._tour.glyph(key));
        else caps.append(node('kbd', key, 'g'));
      }
      item.append(caps, node('span', label, 'lab'));
      hints.push(item);
    };
    if (usePad) {
      add(['dpad', 'L'], 'Navigate');
      add(['x'], 'Select');
      add(['o'], 'Back');
      add(['tri'], 'Find', 'ost-hint-search');
      add(['R'], 'Scroll', 'ost-hint-scroll');
      add(['↔'], 'Adjust slider', 'ost-hint-slider');
      for (const [, key, , label] of padPlayback) add([key], label, 'ost-hint-playback');
    } else {
      add(['Tab'], 'Next control');
      add(['↑', '↓', '←', '→'], 'Navigate', 'ost-hint-navigation');
      add(['Enter'], 'Select', 'ost-hint-select');
      add(['Esc'], 'Back');
      add(['/'], 'Find', 'ost-hint-search');
      add(['←', '→'], 'Adjust slider', 'ost-hint-slider');
      add(['Ctrl', 'Z'], 'Undo', 'ost-hint-undo');
      for (const [key, , label] of keyboardPlayback) add([key.toUpperCase()], label, 'ost-hint-playback');
    }
    bar.replaceChildren(...hints);
  }
  function build() {
    dialog = node('section', '', 'ost');
    dialog.hidden = true;
    dialog.setAttribute('aria-labelledby', 'ost-title');
    dialog.innerHTML = `<div class="ost-scroll"><div class="ost-inner">
      <header><h2 id="ost-title">Soundtracks</h2></header>
      <nav class="ost-nav"><button class="ost-step-back" hidden>Back</button><button class="ost-add">Add soundtrack</button><button class="ost-collection-order" hidden>Order albums</button><button class="ost-resume" hidden>Continue listening</button><button class="ost-queue">Play queue</button><button type="button" class="ost-close" aria-label="Return to game library">Back to games</button></nav>
      <div class="ost-source" hidden><button data-source="own">From my game library</button><button data-source="online">A game outside my library</button></div>
      <div class="ost-search" hidden><label for="ost-game">Search games</label><input id="ost-game" type="search" maxlength="160" autocomplete="off"></div>
      <div class="ost-results"></div>
      <p class="ost-status" role="status"></p>
      <button type="button" class="ost-helper" hidden>Install YouTube lookup helper</button>
      <form class="ost-playlist" hidden><input aria-label="YouTube playlist or album URL" placeholder="Or paste a YouTube playlist or album URL"><button>Open link</button></form>
      <div class="ost-shelf-search" hidden><label for="ost-shelf-filter">Search this collection</label><input type="search" id="ost-shelf-filter"><p class="ost-shelf-filter-status" role="status"></p></div>
      <div class="ost-records" aria-label="Soundtrack releases"></div>
      <div class="ost-layout">
        <section class="ost-album" hidden aria-label="Album tracks"></section>
        <section class="ost-deck" hidden aria-label="Record player">
          <div class="ost-turntable" aria-hidden="true">
            <div class="ost-sleeve"></div><div class="ost-disc"><div class="ost-vinyl"></div></div>
            <div class="ost-platter"></div><div class="ost-arm"></div>
          </div>
          <p class="ost-deck-preview" hidden></p>
          <div class="ost-media-home"><div class="ost-media"><div class="ost-controls" hidden><p class="ost-playing-album"></p><h3 class="ost-now"></h3><p class="ost-player-status" role="status"></p>

          <label class="ost-progress"><span>0:00 / 0:00</span><input type="range" min="0" max="1" step="1" value="0" aria-label="Playback position"></label>
          <div class="ost-button-group"><div class="ost-transport">
            <button type="button" data-act="previous" aria-label="Previous track">|‹</button>
            <button type="button" data-act="back" aria-label="Rewind 10 seconds">−10</button>
            <button type="button" data-act="play">Play</button>
            <button type="button" data-act="forward" aria-label="Fast-forward 10 seconds">+10</button>
            <button type="button" data-act="next" aria-label="Next track">›|</button>
          </div>
          <div class="ost-transport">
            <button type="button" data-act="shuffle" aria-pressed="false">Shuffle</button>
            <button type="button" data-act="repeat">Repeat off</button>
            <button type="button" data-act="count" hidden aria-label="Track repeat count">∞ plays</button>
            <button type="button" data-act="playlist"></button><button type="button" data-act="favorite" aria-pressed="false"></button>
            <label class="ost-volume">${icon("volume")} <input type="range" min="0" max="100" value="70" aria-label="Volume"></label>
          </div></div></div><aside class="ost-player-dock" hidden><span>YouTube</span><div class="ost-video" aria-label="YouTube player"></div></aside></div></div>
        </section>
      </div>
      <footer>Track lists and playback from YouTube. Game data and images from Wikimedia and Steam. Vinyl scans from Cover Art Archive when available.</footer>
      <div class="ost-keys" hidden aria-label="On-screen keyboard"></div>
    </div></div><div class="ost-hints-row"><div class="hints ost-hints" role="group" aria-label="Soundtracks controls"></div></div><div class="ost-undo" hidden><span role="status"></span><button type="button">Undo</button></div><div class="ost-shelf-preview" hidden aria-hidden="true"></div><aside class="ost-mini" hidden aria-label="Now playing"><button type="button" class="ost-return-playing ost-mini-line"></button></aside>`;
    document.body.append(dialog);
    find('.ost-close').onclick = close;
    dialog.addEventListener('pointerdown', () => {
      dialog.classList.remove('ost-pad');
      showControlHints(false);
    });
    dialog.addEventListener('focusin', event => { if (!event.target.closest('.ost-records')) clearShelfPreview(); });
    dialog.addEventListener('focusin', event => {
      if (event.target.dataset.ostFocus) viewFocus.set(viewKey, event.target.dataset.ostFocus);
    });
    dialog.addEventListener('keydown', event => {
      showControlHints(false);
      if (event.defaultPrevented || event.altKey || event.metaKey) return;
      const active = document.activeElement;
      const typing = active?.matches('input:not([type="range"]),textarea');
      if (event.key === 'Escape' || event.key === 'Backspace' && !typing) { event.preventDefault(); back(); return; }
      if (typing) return;
      const scope = modalScope();
      if (scope === dialog && (event.key === '/' || event.ctrlKey && event.key.toLowerCase() === 'f') && !find('.ost-shelf-search').hidden) {
        event.preventDefault();
        placeFocus(find('#ost-shelf-filter'));
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'z' && undoAction) { event.preventDefault(); find('.ost-undo button').click(); return; }
      if (event.ctrlKey) return;
      const directions = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] };
      const vector = directions[event.key];
      if (vector?.[1] && moveGrabbed(vector[1])) { event.preventDefault(); return; }
      if (vector && !(active?.type === 'range' && vector[0])) {
        event.preventDefault();
        dialog.classList.remove('ost-pad');
        moveFocus(scope, active, ...vector);
      } else if (scope === dialog && playingEntry) {
        const action = keyboardPlayback.find(([key]) => key === event.key.toLowerCase())?.[1];
        if (action) { event.preventDefault(); transport(action); }
      }
    });
    find('.ost-add').onclick = chooseSource;
    find('#ost-shelf-filter').oninput = applyShelfSearch;
    find('.ost-undo button').onclick = () => { const run = undoAction; clearUndo(); run?.(); };
    find('.ost-collection-order').onclick = showCollectionOrder;
    find('.ost-resume').onclick = continueListening;
    find('.ost-queue').onclick = () => showCollection({ type: 'queue' });
    find('.ost-return-playing').onclick = () => returnToPlaying();
    find('.ost-step-back').onclick = back;
    for (const source of dialog.querySelectorAll('[data-source]')) source.onclick = () => chooseGame(source.dataset.source);
    find('.ost-playlist').onsubmit = event => {
      event.preventDefault();
      const url = event.currentTarget.elements[0].value.trim();
      if (url) preview(url);
    };
    find('.ost-helper').onclick = installHelper;
    const transportLabels = { previous: 'Previous track', back: 'Rewind 10 seconds', play: 'Play',
      forward: 'Fast-forward 10 seconds', next: 'Next track', shuffle: 'Shuffle', repeat: 'Repeat off', playlist: 'Add to playlist', favorite: 'Favorite', count: 'Repeat count: unlimited' };
    for (const control of dialog.querySelectorAll('[data-act]')) {
      const action = control.dataset.act;
      decorate(control, action, transportLabels[action], ['back', 'forward'].includes(action) ? '10' : '');
      control.onclick = () => transport(action);
    }
    find('.ost-progress input').onchange = e => {
      const time = +e.target.value;
      command('seek', time);
      if (lastState) lastState.time = time;
      saveResume(time);
    };
    find('.ost-volume input').oninput = e => { volume = +e.target.value; command('volume', volume); };
    let boundsFrame;
    const playerLayoutObserver = new ResizeObserver(() => {
      if (boundsFrame) return;
      boundsFrame = requestAnimationFrame(() => {
        boundsFrame = null;
        syncBounds();
      });
    });
    for (const region of ['.ost-video', '.ost-scroll', '.ost-inner', '.ost-mini', '.ost-hints-row', '.ost-player-dock', '.ost-nav', '.ost-controls']) playerLayoutObserver.observe(find(region));
    const records = find('.ost-records');
    records.addEventListener('focusin', event => {
      if (dialog.classList.contains('ost-shelf') && event.target.matches('.ost-record')) selectRecord(event.target);
    });
    window.addEventListener('resize', syncBounds);
    window.addEventListener('pagehide', () => saveResume());
    find('.ost-scroll').addEventListener('scroll', syncBounds, { passive: true });
  }
  function keyboardFor(input) {
    const keyboard = find('.ost-keys');
    if (!keyboard.hidden) return;
    keyboardInput = input;
    const popup = input.closest('dialog[open]');
    if (popup) popup.append(keyboard);
    keyboard.classList.toggle('ost-modal-keyboard', !!popup);
    keyboard.replaceChildren();
    const hint = popup ? 'Enter a playlist name' : 'Type to search';
    const value = node('output', input.value || hint);
    keyboard.append(value);
    const keys = node('div', '', 'ost-key-grid');
    for (const key of '1234567890QWERTYUIOPASDFGHJKL-ZXCVBNM./:'.split('').concat(['Space', 'Delete', 'Done'])) {
      keys.append(button(key, () => {
        if (key === 'Done') { hideKeyboard(); return; }
        input.value = key === 'Delete' ? input.value.slice(0, -1) : input.value + (key === 'Space' ? ' ' : key.toLowerCase());
        value.textContent = input.value || hint;
        input.dispatchEvent(new Event('input'));
      }));
    }
    keyboard.append(keys);
    keyboard.hidden = false;
    keys.firstElementChild.focus();
  }
  function hideKeyboard() {
    const keyboard = find('.ost-keys');
    if (!keyboard) return;
    keyboard.hidden = true;
    keyboard.classList.remove('ost-modal-keyboard');
    find('.ost-inner').append(keyboard);
    keyboardInput?.focus();
    keyboardInput = null;
  }
  function back() {
    if (!find('.ost-keys').hidden) { hideKeyboard(); return; }
    const popup = find('.ost-action-popup[open]') || find('.ost-cover-confirm[open]') || find('.ost-cover-picker[open]');
    if (popup) { popup.querySelector('.ost-cover-cancel').click(); return; }
    if (grabbed && visibleContext === grabbed.context) {
      const { ref, items, from, context, list } = grabbed;
      grabbed = null;
      moveCollectionEntry(items, ref, from, context, list);
      find('.ost-grab-track[aria-pressed=true]')?.setAttribute('aria-pressed','false');
      return;
    }
    if (manualPlaylist && visibleContext?.key === manualPlaylist) {
      const context = visibleContext;
      manualPlaylist = manualSnapshot = null;
      showCollection(context);
      return;
    }
    if (previousStep) previousStep();
    else close();
  }
  function close() {
    saveResume();
    clearUndo();
    stopPlayback();
    reset();
    dialog.hidden = true;
    document.body.classList.remove('soundtracks-open');
    dialog.classList.remove('ost-pad');
    document.getElementById('app').inert = false;
    previousFocus?.focus();
  }
  function reset(message = '') {
    revision++;
    clearTimeout(debounce);
    clearShelfPreview();
    visibleContext = null;
    collectionDeckKey = null;
    previewEntry = null;
    currentAlbum = null;
    find('.ost-cover-picker')?.remove();
    if (!find('.ost-keys').hidden) hideKeyboard();
    find('.ost-action-popup')?.remove();
    dialog.style.removeProperty('--album-color');
    for (const cls of ['source', 'search', 'playlist', 'helper', 'album', 'deck']) find('.ost-' + cls).hidden = true;
    find('.ost-records').replaceChildren();
    find('.ost-results').replaceChildren();
    find('.ost-scroll').scrollTop = 0;
    status(message);
    updatePlayerLayout();
    return revision;
  }
  function stage(name, goBack) {
    previousStep = goBack;
    dialog.classList.toggle('ost-shelf', name === 'Soundtracks');
    find('#ost-title').textContent = name;
    viewKey = name;
    find('.ost-shelf-search').hidden = !['Soundtracks','My Playlist'].includes(name);
    find('#ost-shelf-filter').value = '';
    find('.ost-shelf-filter-status').textContent = '';
    find('.ost-step-back').hidden = !goBack;
    find('.ost-add').hidden = !!goBack;
    const sorting = find('.ost-collection-order');
    sorting.hidden = !['Soundtracks', 'My Playlist'].includes(name);
    sorting.textContent = name === 'My Playlist' ? 'Order playlists' : 'Order albums';
    find('.ost-resume').hidden = !!goBack || !collection.resume || !!playingEntry;
    find('.ost-queue').hidden = name === 'Play queue';
    updatePlayerLayout();
  }
  async function browse(added) {
    const token = reset('Loading your soundtrack library...');
    selected = null;
    stage('Soundtracks');
    try {
      const albums = await api.soundtrackList();
      if (!current(token)) return;
      albumsByKey = new Map(albums.map(album => [album.key, album]));
      find('.ost-resume').hidden = !!playingEntry || !resolveTrack(collection.resume?.entry);
      savedGames = new Set(albums.map(album => album.game?.id).filter(Boolean));
      status(albums.length ? '' : 'Your soundtrack library is empty. Add a soundtrack to get started.');
      const records = find('.ost-records');
      const my = squareAction('My Playlist', playlists, '\u266b');
      my.dataset.ostFocus = 'playlists';
      my.classList.add('ost-playlists-entry');
      records.append(my);
      const ordered = orderedCollection(albums, collection.albumSort || 'recent', true);
      for (const album of ordered) {
        const card = recordCard(album, () => openAlbum(album));
        shelfArt.set(card, { album });
        card.dataset.ostFocus = 'album:' + album.key;
        card.dataset.ostSearch = [album.title, album.artist, album.game?.title, album.game?.platform].filter(Boolean).join(' ');
        records.append(card);
      }
      if (added) openAlbum(added);
      else {
        const first = records.firstElementChild;
        restoreViewFocus(first || find('.ost-add'));
        refreshCovers(ordered, token);
      }
    } catch (error) { if (current(token)) status(error.message); }
  }
  async function refreshCovers(albums, token) {
    for (const [index, album] of albums.entries()) {
      if (!current(token)) return;
      if (album.officialCover || album.coverVersion) continue;
      try {
        const updated = await api.soundtrackArt(album.key);
        if (!updated || !current(token)) return;
        Object.assign(album, updated);
        const artwork = find('.ost-records').children[index + 1]?.querySelector('.ost-cover');
        if (artwork && album.cover) setArtwork(artwork, album.cover);
      } catch {}
    }
  }
  function selectRecord(card) {
    scheduleShelfPreview(card);
    for (const other of find('.ost-records').children) {
      if (other === card) other.setAttribute('aria-current', 'true');
      else other.removeAttribute('aria-current');
    }
  }
  function chooseSource() {
    reset('Where is the game?');
    selected = null;
    stage('Add soundtrack', () => browse());
    find('.ost-source').hidden = false;
    find('.ost-source button').focus();
  }
  function chooseGame(source, query = "") {
    reset();
    stage("Choose a game", chooseSource);
    sourceMode = source;
    find('.ost-search').hidden = false;
    const input = find('#ost-game');
    input.value = query;
    find('.ost-search label').textContent = source === 'own' ? 'Search your games' : 'Search games by title';
    const results = find('.ost-results');
    const match = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    async function lookup(token) {
      const query = input.value.trim();
      try {
        if (source === 'online' && query.length < 2) {
          status('Enter at least two characters to find a game and choose its platform.');
          return;
        }
        gameQuery = query;
        const items = source === 'own'
          ? games.filter(item => !savedGames.has('local:' + item.id) && match(item.title + ' ' + item.sys).includes(match(query))).slice(0, 80)
            .map(item => ({ id: 'local:' + item.id, title: item.title, platform: item.sys || 'PC', art: item.art }))
          : await api.soundtrackGames(query);
        if (!current(token)) return;
        status(items.length ? '' : 'No matching games found.');
        for (const item of items) {
          const row = button('', () => search(item), 'ost-game-row');
          const art = node('span', '', 'ost-game-art');
          if (item.art) setArtwork(art, item.art);
          const label = node('span', '', 'ost-game-label');
          label.append(node('strong', item.title), node('small', item.platform));
          row.append(art, label);
          results.append(row);
        }
      } catch (error) { if (current(token)) status(error.message); }
    }
    input.oninput = () => {
      clearTimeout(debounce);
      const token = ++revision;
      results.replaceChildren();
      if (source === 'own') lookup(token);
      else {
        status('Searching games...');
        debounce = setTimeout(() => lookup(token), 350);
      }
    };
    input.focus();
    lookup(revision);
  }
  async function installHelper() {
    const control = find('.ost-helper');
    const token = revision;
    control.disabled = true;
    status('Installing the YouTube lookup helper...');
    try {
      if (!await api.clipHelper()) throw new Error('Could not install the lookup helper. Try again.');
      if (current(token) && selected) search(selected);
    } catch (error) { if (current(token)) status(error.message); }
    finally { control.disabled = false; }
  }
  async function search(game) {
    const token = reset('Looking for YouTube soundtracks for ' + game.title + ' (' + game.platform + ')...');
    selected = game;
    stage('Choose a soundtrack', () => chooseGame(sourceMode, gameQuery));
    find('.ost-step-back').focus();
    try {
      const have = await api.soundtrackHelper();
      if (!current(token)) return;
      if (!have) {
        find('.ost-helper').hidden = false;
        status('Install the lookup helper to find YouTube albums and load their tracks.');
        return;
      }
      find('.ost-playlist').hidden = false;
      const results = await Promise.allSettled([
        api.soundtrackSearch(game.title, game.platform), api.soundtrackOfficial(game.title), api.soundtrackSearch(game.title)
      ]);
      if (!current(token)) return;
      const seen = new Set();
      for (const release of results.flatMap(result => result.value || [])) {
        if (seen.has(release.id)) continue;
        seen.add(release.id);
        find('.ost-records').append(recordCard(release, () => preview(release.id)));
      }
      status(seen.size ? 'Choose a release to see its track list.' : 'No releases found. You can paste a YouTube playlist link.');
    } catch (error) { if (current(token)) status(error.message); }
  }
  async function preview(id) {
    const game = selected;
    if (!game) return;
    const token = reset('Loading the track list...');
    stage('Review soundtrack', () => search(game));
    find('.ost-step-back').focus();
    try {
      const album = await api.soundtrackAlbum(id);
      if (!current(token)) return;
      const save = button('Add to soundtrack library', async () => {
        save.disabled = true;
        status('Saving the track list and checking for vinyl artwork...');
        try {
          const saved = await api.soundtrackAdd(game, id);
          if (current(token)) browse(saved);
        } catch (error) {
          if (current(token)) { status(error.message); save.disabled = false; }
        }
      });
      save.disabled = !album.tracks.length;
      showAlbum(album, save);
      status(album.tracks.length ? '' : 'This release has no available tracks.');
      if (!save.disabled) save.focus();
    } catch (error) { if (current(token)) status(error.message); }
  }
  function recordCard(release, action) {
    const card = button('', action, 'ost-record');
    card.setAttribute('aria-label', [release.title, release.game?.platform, release.artist || release.source].filter(Boolean).join(', '));
    card.onpointerenter = () => { if (dialog.classList.contains('ost-shelf')) selectRecord(card); };
    const art = node('span', '', 'ost-cover');
    if (!release.cover) art.innerHTML = '<span class="ost-vinyl" aria-hidden="true"></span>';
    if (release.cover) setArtwork(art, release.cover);
    art.setAttribute('aria-hidden', 'true');
    const details = node('span', '', 'ost-record-details');
    details.append(node('strong', release.title),
      node('small', [release.game?.platform, release.artist || release.source].filter(Boolean).join(' / ')));
    card.append(art, details);
    return card;
  }
  function openAlbum(album) {
    reset();
    stage('Now playing', () => browse());
    visibleContext = { type: 'album', key: album.key };
    viewKey = 'album:' + album.key;
    albumsByKey.set(album.key, album);
    showAlbum(album);
    updatePlayerLayout();
    if (!album.officialCover && !album.coverVersion) api.soundtrackArt(album.key).then(updated => {
      if (updated?.cover && !dialog.hidden && currentAlbum === album) {
        Object.assign(album, updated);
        if (!playingEntry || playingEntry.album === album.key) setRecordArt(album);
      }
    }).catch(() => {});
  }
  function removalControls(album) {
    const actions = node('div', '', 'ost-remove');
    const ask = button('Remove soundtrack', () => {
      const token = revision;
      const confirm = button('Remove', async () => {
        confirm.disabled = true;
        cancel.disabled = true;
        try {
          await api.soundtrackRemove(album.key);
          if (playingEntry?.album === album.key) stopPlayback();
          collection.queue = collection.queue.filter(ref => ref.album !== album.key);
          for (const list of collection.playlists) list.tracks = list.tracks.filter(ref => ref.album !== album.key);
          if (collection.resume?.entry.album === album.key) collection.resume = null;
          saveCollection();
          if (!dialog.hidden && currentAlbum === album) browse();
        } catch (error) {
          if (!dialog.hidden && currentAlbum === album) {
            status(error.message);
            confirm.disabled = false;
            cancel.disabled = false;
          }
        }
      });
      const cancel = button('Cancel', () => { actions.replaceChildren(ask); ask.focus(); });
      actions.replaceChildren(node('span', 'Remove this soundtrack from your collection?'), confirm, cancel);
      if (current(token)) cancel.focus();
    });
    actions.append(ask);
    return actions;
  }
  function showAlbum(album, save) {
    currentAlbum = album;
    const panel = find('.ost-album');
    setRecordArt(album);
    find('.ost-deck-preview').hidden = true;
    panel.replaceChildren(node('h3', album.title),
      node('p', [album.game?.platform, album.artist, album.artworkSource].filter(Boolean).join(' / '), 'ost-artist'));
    if (save) panel.append(save);
    else {
      const actions = removalControls(album);
      const change = button('Change cover', () => openCoverPicker(album, change), 'ost-change-cover');
      const toolbar = node('div', '', 'ost-album-actions');
      toolbar.append(actions, change);
      panel.append(toolbar);
    }
    const list = node('div', '', 'ost-tracklist');
    for (const [index, track] of album.tracks.entries()) {
      const row = save ? node('div', '', 'ost-track') : button('', () => pickTrack(index), 'ost-track');
      row.append(node('span', String(index + 1)), node('strong', track.title),
        node('span', track.length ? timeLabel(track.length) : ''));
      if (save) list.append(row);
      else {
        row.dataset.album = album.key;
        row.dataset.video = track.id;
        row.dataset.ostFocus = 'track:' + album.key + ':' + track.id;
        row.title = track.title;
        row.setAttribute('aria-current', String(sameTrack(playingEntry, refOf(album, track))));
        const line = node('div', '', 'ost-collection-track');
        const queue = button('', () => queueTrack(refOf(album, track)), 'ost-track-action');
        decorate(queue, 'queue', 'Queue options for ' + track.title);
        line.append(row, queue);
        watchTrackPreview(refOf(album, track), line);
        list.append(line);
      }
    }
    if (album.limited) panel.append(node('p', 'Showing the first 1,000 playlist entries.'));
    panel.append(list);
    panel.hidden = false;
    find('.ost-deck').hidden = !!save;
    find('.ost-controls').hidden = true;
    find('.ost-now').textContent = '';
    if (!save && album.tracks.length) {
      previewEntry = refOf(album, album.tracks[0]);
      restoreViewFocus(list.querySelector('button'));
    }
  }
  async function openCoverPicker(album, trigger) {
    if (find('.ost-cover-picker')) return;
    const panel = find('.ost-album');
    const picker = node('dialog', '', 'ost-cover-picker');
    picker.setAttribute('aria-labelledby', 'ost-cover-title');
    const message = node('p', 'Looking for covers...');
    message.setAttribute('role', 'status');
    const options = node('div', '', 'ost-cover-options');
    const closePicker = () => {
      picker.close();
      picker.remove();
      trigger.focus({ preventScroll: true });
    };
    const cancel = button('Cancel', closePicker, 'ost-cover-cancel');
    const actions = node('div', '', 'ost-cover-actions');
    actions.append(cancel);
    const existing = node('div', '', 'ost-cover-current');
    if (album.cover) {
      const art = node('span', '', 'ost-cover');
      setArtwork(art, album.cover);
      existing.append(art, node('span', 'Current cover'));
    }
    const title = node('h4', 'Choose cover');
    title.id = 'ost-cover-title';
    picker.append(title, existing, message, actions, options);
    picker.addEventListener('cancel', event => {
      event.preventDefault();
      if (!cancel.disabled) closePicker();
    });
    dialog.append(picker);
    placeCoverPicker();
    picker.showModal();
    cancel.focus({ preventScroll: true });
    try {
      const { choices, archiveUnavailable } = await api.soundtrackCoverChoices(album.key);
      if (!picker.isConnected || currentAlbum !== album) return;
      message.textContent = archiveUnavailable ? 'Cover Art Archive lookup is temporarily unavailable. Other sources are shown below.'
        : choices.length ? '' : 'No alternative covers found.';
      for (const choice of choices) {
        const card = button('', () => confirmCover(album, choice, card, picker, panel, closePicker), 'ost-cover-choice');
        const art = node('span', '', 'ost-cover');
        setArtwork(art, choice.thumb || choice.url, undefined, choice.thumb ? choice.url : undefined);
        card.append(art, node('strong', choice.source), node('small', choice.title));
        options.append(card);
      }
    } catch (error) {
      if (picker.isConnected) message.textContent = error.message;
    }
  }
  function confirmCover(album, choice, card, picker, panel, closePicker) {
    if (find('.ost-cover-confirm')) return;
    const confirmation = node('dialog', '', 'ost-cover-confirm');
    confirmation.setAttribute('aria-labelledby', 'ost-cover-confirm-title');
    const title = node('h4', 'Use this cover?');
    title.id = 'ost-cover-confirm-title';
    const art = node('span', '', 'ost-cover');
    setArtwork(art, choice.thumb || choice.url, undefined, choice.thumb ? choice.url : undefined);
    const details = node('p', [choice.title, choice.source].filter(Boolean).join(' / '));
    const status = node('p', '', 'ost-cover-confirm-status');
    status.setAttribute('role', 'status');
    const cancel = button('Cancel', () => {
      confirmation.close();
      confirmation.remove();
      card.focus({ preventScroll: true });
    }, 'ost-cover-cancel');
    const use = button('Use cover', async () => {
      use.disabled = cancel.disabled = true;
      status.textContent = 'Downloading cover...';
      try {
        const updated = await api.soundtrackApplyCover(album.key, choice.id);
        if (!confirmation.isConnected || currentAlbum !== album) return;
        Object.assign(album, updated);
        if (!playingEntry || playingEntry.album === album.key) setRecordArt(album);
        panel.querySelector('.ost-artist').textContent = [album.game?.platform, album.artist, album.artworkSource].filter(Boolean).join(' / ');
        confirmation.close();
        closePicker();
      } catch (error) {
        if (!confirmation.isConnected) return;
        status.textContent = error.message;
        use.disabled = cancel.disabled = false;
        use.focus({ preventScroll: true });
      }
    });
    const actions = node('div', '', 'ost-cover-actions');
    actions.append(cancel, use);
    confirmation.append(title, art, details, status, actions);
    confirmation.addEventListener('cancel', event => {
      event.preventDefault();
      cancel.click();
    });
    picker.append(confirmation);
    placeCoverPicker();
    confirmation.showModal();
    cancel.focus({ preventScroll: true });
  }
  function setSleeve(url) {
    const vinyl = find('.ost-disc .ost-vinyl');
    vinyl.style.removeProperty('--record-label');
    dialog.style.removeProperty('--album-color');
    return setArtwork(find('.ost-sleeve'), url, image => {
      if (!image.isConnected || dialog.hidden) return;
      try {
        const canvas = node('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, 64, 64);
        const pixels = ctx.getImageData(0, 0, 64, 64).data;
        const bins = new Map();
        let dominant;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] < 128) continue;
          const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
          const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
          let bin = bins.get(key);
          if (!bin) { bin = { count: 0, r: 0, g: 0, b: 0 }; bins.set(key, bin); }
          bin.count++;
          bin.r += r;
          bin.g += g;
          bin.b += b;
          if (!dominant || bin.count > dominant.count) dominant = bin;
        }
        if (dominant) {
          const rgb = [dominant.r, dominant.g, dominant.b].map(channel => Math.round(channel / dominant.count));
          const color = 'rgb(' + rgb.join(', ') + ')';
          vinyl.style.setProperty('--record-label', color);
          dialog.style.setProperty('--album-color', color);
        }
      } catch {}
    });
  }
  function setArtwork(container, url, onload, fallback) {
    container.replaceChildren();
    if (!url) return;
    const image = node('img');
    image.alt = '';
    image.onerror = () => {
      if (fallback && fallback !== url) {
        image.onerror = () => image.remove();
        image.src = fallback;
      } else image.remove();
    };
    if (onload) {
      if (url.startsWith('bsfile:')) image.crossOrigin = 'anonymous';
      image.onload = () => onload(image);
    }
    container.append(image);
    image.src = url;
    return image;
  }
  function timeLabel(seconds) {
    const time = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
  }
  function positionPlayerDock() {
    const dock = find('.ost-player-dock');
    const floating = !dock.hidden && !dialog.classList.contains('ost-mini-active');
    const host = floating ? dialog : find('.ost-media');
    if (dock.parentElement !== host) host.append(dock);
  }
  function playerRect() {
    if (dialog.hidden || find('.ost-player-dock').hidden) return null;
    const rect = find('.ost-video').getBoundingClientRect();
    const scroll = find('.ost-scroll');
    const contentRight = scroll.getBoundingClientRect().left + scroll.clientWidth;
    // The native view sits above Chromium's page. Respect the outer scrollbar gutter.
    const hints = find('.ost-hints').getBoundingClientRect();
    const overlapsHints = rect.left < hints.right && rect.right > hints.left && rect.top < hints.bottom && rect.bottom > hints.top;
    if (rect.right > contentRight + 1 || rect.top < 0 || rect.bottom > innerHeight + 1 || overlapsHints) return null;
    return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
  }
  function placeCoverPicker() {
    const video = playerRect();
    for (const picker of dialog.querySelectorAll('.ost-cover-picker, .ost-cover-confirm')) {
      picker.classList.toggle('ost-cover-playing', !!video);
      picker.style.removeProperty('--picker-width');
      picker.style.removeProperty('--picker-height');
      if (!video) continue;
      if (video.x >= 370) picker.style.setProperty('--picker-width', (video.x - 40) + 'px');
      else picker.style.setProperty('--picker-height', Math.max(160, video.y - 40) + 'px');
    }
  }
  function syncBounds() {
    positionPlayerDock();
    const scroll = find('.ost-scroll');
    const gutter = Math.max(0, scroll.offsetWidth - scroll.clientWidth) + 'px';
    if (dialog.style.getPropertyValue('--ost-scrollbar') !== gutter) dialog.style.setProperty('--ost-scrollbar', gutter);
    const controlsHeight = find('.ost-hints-row').offsetHeight + 'px';
    if (dialog.style.getPropertyValue('--ost-hints-height') !== controlsHeight) dialog.style.setProperty('--ost-hints-height', controlsHeight);
    const mini = find('.ost-mini');
    if (!mini.hidden) {
      const height = Math.ceil(mini.getBoundingClientRect().height) + 'px';
      if (dialog.style.getPropertyValue('--mini-height') !== height) dialog.style.setProperty('--mini-height', height);
    }
    const dock = find('.ost-player-dock');
    if (!dock.hidden && !dialog.classList.contains('ost-mini-active')) {
      const dockRect = dock.getBoundingClientRect();
      const turntableTop = find('.ost-turntable').getBoundingClientRect().top + scroll.scrollTop;
      const clearance = Math.max(0, Math.floor((dockRect.top - turntableTop - 12) * 2.5)) + 'px';
      if (dialog.style.getPropertyValue('--ost-turntable-clearance') !== clearance) {
        dialog.style.setProperty('--ost-turntable-clearance', clearance);
      }
      for (const name of ['progress', 'volume']) {
        const slider = find('.ost-' + name).getBoundingClientRect();
        const property = '--ost-' + name + '-clearance';
        const value = slider.bottom + scroll.scrollTop + 8 > dockRect.top ? 'calc(var(--dock-width) + 14px)' : '0px';
        if (dialog.style.getPropertyValue(property) !== value) dialog.style.setProperty(property, value);
      }
      const dockSpace = Math.ceil(dockRect.height + 10) + 'px';
      if (dialog.style.getPropertyValue('--ost-dock-space') !== dockSpace) dialog.style.setProperty('--ost-dock-space', dockSpace);
    }
    const navBottom = Math.ceil(find('.ost-nav').getBoundingClientRect().bottom + 12);
    const previewTop = Math.max(12, Math.min(navBottom, scroll.clientHeight));
    if (dialog.style.getPropertyValue('--ost-preview-top') !== previewTop + 'px') dialog.style.setProperty('--ost-preview-top', previewTop + 'px');
    const scrollHeight = scroll.clientHeight + 'px';
    if (dialog.style.getPropertyValue('--ost-content-height') !== scrollHeight) dialog.style.setProperty('--ost-content-height', scrollHeight);
    placeCoverPicker();
    if (trackIndex >= 0) api.soundtrackBounds(playerRect()).catch(() => {});
  }

  function stopPlayback() {
    if (playingEntry) api.soundtrackStop().catch(() => {});
    playbackRevision++;
    recordMotion?.cancel();
    changingRecord = false;
    find('.ost-deck').classList.remove('swapping', 'seated', 'spinning-up');
    clearInterval(polling);
    generation = undefined;
    trackIndex = -1;
    playingEntry = playingContext = null;
    contextCursor = -1;
    resumeSeek = undefined;
    lastState = null;
    find('.ost-controls').hidden = true;
    find('.ost-player-dock').hidden = true;
    positionPlayerDock();
    dialog.classList.remove('ost-docked');
    find('.ost-deck').classList.remove('loaded', 'playing');
    updatePlayerLayout();
  }
  function command(action, value) {
    if (generation !== undefined) api.soundtrackControl(generation, action, value).catch(() => {});
  }
  function makeOrder(start) {
    order = refsFor(playingContext).map((_, index) => index);
    if (!shuffle || start < 0 || !order.includes(start)) return;
    order.splice(order.indexOf(start), 1);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    order.unshift(start);
  }
  function pickTrack(index) {
    const ref = refOf(currentAlbum, currentAlbum.tracks[index]);
    startContext({ type: 'album', key: currentAlbum.key }, index);
    playEntry(ref, { history: false });
  }
  function step(direction, ended = false) {
    if (!playingEntry) return;
    if (ended && repeat === 'one' && trackPlays < repeatCount) {
      playEntry(playingEntry, { repeated: true, queued: playingFromQueue, history: false });
      return;
    }
    if (direction < 0) {
      while (playHistory.length) {
        const previous = playHistory.pop();
        if (!resolveTrack(previous.entry)) continue;
        contextCursor = previous.cursor;
        playEntry(previous.entry, { queued: previous.queued, history: false });
        return;
      }
    } else {
      while (collection.queue.length) {
        const entry = collection.queue.shift();
        saveCollection();
        if (!resolveTrack(entry)) continue;
        const view = visibleContext;
        playEntry(entry, { queued: true }).then(() => { if (view?.type === 'queue' && visibleContext === view) showCollection(view, true); });
        return;
      }
    }
    const refs = refsFor(playingContext);
    if (!refs.length) return;
    const old = order.indexOf(contextCursor);
    let index = old + direction;
    if (index >= order.length || index < 0) {
      if (repeat !== 'all') return;
      index = direction > 0 ? 0 : order.length - 1;
    }
    const next = order[index];
    if (!resolveTrack(refs[next])) return;
    playEntry(refs[next], { cursor: next });
  }
  function syncPlaybackOptions() {
    find('[data-act="shuffle"]').setAttribute('aria-pressed', String(shuffle));
    const control = find('[data-act="repeat"]');
    const label = playingContext?.type === 'playlist' ? 'playlist' : playingContext?.type === 'queue' ? 'queue' : 'album';
    decorate(control, 'repeat', { off: 'Repeat off', all: 'Repeat ' + label, one: 'Repeat track' }[repeat], repeat === 'one' ? '1' : '');
    control.setAttribute('aria-pressed', String(repeat !== 'off'));
    find('[data-act="count"]').hidden = repeat !== 'one';
  }
  function transport(action) {
    if (action === 'previous') step(-1);
    else if (action === 'next') step(1);
    else if (action === 'playlist') addToPlaylist();
    else if (action === 'favorite') toggleFavorite();
    else if (action === 'play') {
      if (lastState?.state === 0) playEntry(playingEntry, { queued: playingFromQueue, history: false });
      else command(lastState?.state === 1 ? 'pause' : 'play');
    } else if (action === 'back' || action === 'forward') {
      const time = (lastState?.time || 0) + (action === 'back' ? -10 : 10);
      command('seek', Math.min(lastState?.duration || Infinity, Math.max(0, time)));
    } else if (action === 'shuffle') {
      shuffle = !shuffle;
      makeOrder(contextCursor);
      syncPlaybackOptions();
      saveResume();
    } else if (action === 'repeat') {
      repeat = { off: 'all', all: 'one', one: 'off' }[repeat];
      syncPlaybackOptions();
      trackPlays = 1;
      saveResume();
    } else if (action === 'count') {
      const counts = [Infinity, 2, 3, 5];
      repeatCount = counts[(counts.indexOf(repeatCount) + 1) % counts.length];
      decorate(find('[data-act="count"]'), 'count', repeatCount === Infinity ? 'Repeat count: unlimited' : 'Repeat count: ' + repeatCount, repeatCount === Infinity ? '' : String(repeatCount));
      trackPlays = 1;
    }
  }
  async function samplePlayer(session) {
    if (inFlight) return;
    inFlight = true;
    try {
      const state = await api.soundtrackState(session);
      if (!state || session !== generation || dialog.hidden) return;
      const ended = state.state === 0 && lastState?.state !== 0;
      if (state.state === 1 || state.failed) find('.ost-deck').classList.remove('spinning-up');
      if (state.ready && !lastState?.ready) {
        command('volume', volume);
        if (resumeSeek > 0) command('seek', resumeSeek);
        resumeSeek = undefined;
      }
      lastState = state;
      const playing = state.state === 1;
      find('.ost-deck').classList.toggle('playing', playing && find('.ost-deck').classList.contains('loaded'));
      decorate(find('[data-act="play"]'), playing ? 'pause' : 'play', playing ? 'Pause' : 'Play');
      find('.ost-player-status').textContent = state.failed ? 'YouTube cannot play this track here. Choose another track.' : state.ready ? '' : 'Loading YouTube...';
      find('.ost-progress span').textContent = timeLabel(state.time) + ' / ' + timeLabel(state.duration);
      const seek = find('.ost-progress input');
      seek.max = Math.max(1, state.duration);
      if (!seek.matches(':active')) seek.value = state.time;
      if (ended) step(1, true);
      else if (state.ready && performance.now() - resumeSavedAt > 2500) {
        resumeSavedAt = performance.now();
        saveResume();
      }
    } finally { inFlight = false; }
  }
  async function playEntry(ref, { position = 0, repeated = false, queued = false, history = true, cursor = contextCursor } = {}) {
    const item = resolveTrack(ref);
    if (!item) return;
    const previous = resolveTrack(playingEntry);
    const swap = previous && previous.album.key !== item.album.key && !!visibleContext;
    if (history && playingEntry && !sameTrack(playingEntry, ref)) {
      playHistory.push({ entry: playingEntry, cursor: contextCursor, queued: playingFromQueue });
      if (playHistory.length > 100) playHistory.shift();
    }
    const token = ++playbackRevision;
    recordMotion?.cancel();
    changingRecord = false;
    const deck = find('.ost-deck');
    deck.classList.remove('swapping', 'seated', 'spinning-up');
    clearInterval(polling);
    generation = undefined;
    lastState = null;
    contextCursor = cursor;
    playingEntry = ref;
    if (visibleContext) previewEntry = ref;
    playingFromQueue = queued;
    resumeSeek = position;
    trackIndex = item.album.tracks.indexOf(item.track);
    trackPlays = repeated ? trackPlays + 1 : 1;
    find('.ost-now').textContent = item.track.title;
    find('.ost-player-status').textContent = 'Loading YouTube...';
    decorate(find('[data-act="play"]'), 'play', 'Play');
    find('.ost-progress span').textContent = timeLabel(position) + ' / ' + timeLabel(item.track.length);
    find('.ost-progress input').value = position;
    find('.ost-album').querySelectorAll('.ost-track').forEach(el => el.setAttribute('aria-current', String(el.dataset.album === ref.album && el.dataset.video === ref.video)));
    if (swap) {
      await changeRecord(previous, item, token);
      if (token !== playbackRevision || dialog.hidden) return;
    }
    updatePlayerLayout();
    paintFavorites();
    syncPlaybackOptions();
    saveResume(position);
    try {
      const session = await api.soundtrackPlay(item.track.id, playerRect());
      if (token !== playbackRevision || dialog.hidden) return;
      generation = session;
      polling = setInterval(() => samplePlayer(session).catch(() => {}), 400);
    } catch (error) {
      if (token === playbackRevision && !dialog.hidden) find('.ost-player-status').textContent = error.message;
    }
  }
  window.BS_SOUNDTRACKS = {
    isOpen: () => !!dialog && !dialog.hidden,
    open(library = [], usePad = false) {
      if (!dialog) build();
      if (!dialog.hidden) return;
      games = Array.isArray(library) ? library : [];
      previousFocus = document.activeElement;
      document.getElementById('app').inert = true;
      document.body.classList.add('soundtracks-open');
      dialog.hidden = false;
      showControlHints(usePad);
      browse();
      find('.ost-add').focus();
    },
    pad(pad, previous, now = performance.now()) {
      const pressed = i => pad.buttons[i]?.pressed && !previous[i];
      if ([0, 1, 2, 3, 4, 5, 12, 13, 14, 15].some(pressed) ||
          pad.axes?.slice(0, 2).some(axis => Math.abs(axis) > .55) || Math.abs(pad.axes?.[3] || 0) > .3) {
        showControlHints(true);
      }
      const keyboard = find('.ost-keys');
      const insideKeyboard = !keyboard.hidden;
      if (pressed(1)) { back(); return; }
      const scope = insideKeyboard ? keyboard : modalScope();
      const controls = Array.from(scope.querySelectorAll('button, input'))
        .filter(el => !el.disabled && el.getClientRects().length);
      const active = document.activeElement;
      if (pressed(0)) {
        dialog.classList.add('ost-pad');
        if (active?.matches('input[type="search"], .ost-playlist input, .ost-playlist-form input')) keyboardFor(active);
        else if (controls.includes(active)) {
          if (active.type === 'range') active.dispatchEvent(new Event('change'));
          else active.click();
        } else controls[0]?.focus();
        return;
      }
      if (!insideKeyboard && scope === dialog && pressed(3) && !find('.ost-shelf-search').hidden) { placeFocus(find('#ost-shelf-filter')); return; }
      if (!insideKeyboard && scope === dialog && trackIndex >= 0) {
        for (const [index, , action] of padPlayback) if (pressed(index)) transport(action);
      }
      const x = pad.axes?.[0] || 0, y = pad.axes?.[1] || 0;
      const horizontal = pad.buttons[14]?.pressed ? -1 : pad.buttons[15]?.pressed ? 1 : Math.abs(x) > .55 ? Math.sign(x) : 0;
      const vertical = pad.buttons[12]?.pressed ? -1 : pad.buttons[13]?.pressed ? 1 : Math.abs(y) > .55 ? Math.sign(y) : 0;
      const direction = vertical ? [0, vertical] : [horizontal, 0];
      const key = direction.join(',');
      if (!vertical && !horizontal) { padDirection = ''; }
      else if (key !== padDirection || now >= padNext) {
        dialog.classList.add('ost-pad');
        padNext = now + (key === padDirection ? 115 : 290);
        padDirection = key;
        if (vertical && moveGrabbed(vertical)) return;
        if (controls.includes(active) && active.type === 'range' && direction[0]) {
          active.value = Number(active.value) + direction[0] * (active.closest('.ost-volume') ? 5 : 10);
          active.dispatchEvent(new Event(active.closest('.ost-volume') ? 'input' : 'change'));
          return;
        }
        moveFocus(scope, active, direction[0], direction[1]);
      }
      const scroll = pad.axes?.[3] || 0;
      if (!insideKeyboard && Math.abs(scroll) > .3) {
        const outer = find('.ost-scroll');
        const list = active?.closest('.ost-tracklist');
        const step = scroll * 17;
        if (list) {
          const before = list.scrollTop;
          list.scrollTop += step;
          outer.scrollTop += step - (list.scrollTop - before);
        } else outer.scrollTop += step;
      }
    }
  };
})();
