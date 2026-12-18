(() => {
  'use strict';
  const $ = (selector, parent = document) => parent.querySelector(selector);
  const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
  const films = JSON.parse($('#library').textContent);
  const keys = Object.keys(films);
  const dialog = $('#screen');
  const film = $('video', dialog);
  const chapters = $('#chapters');
  const menu = $('.mast-inner');
  const menuButton = $('.menu-switch');
  const normalClick = e => !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.button === 0;

  function setMenu(open) {
    menu.classList.toggle('is-open', open);
    menuButton.setAttribute('aria-expanded', open);
    menuButton.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
  }
  menuButton.addEventListener('click', () => setMenu(!menu.classList.contains('is-open')));
  document.addEventListener('click', e => {
    if (!menu.contains(e.target) || e.target.closest('a')) setMenu(false);
  });
  menu.addEventListener('focusout', e => { if (!menu.contains(e.relatedTarget)) setMenu(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.classList.contains('is-open')) {
      setMenu(false);
      menuButton.focus();
    }
  });

  const stage = $('.stage');
  const tiles = $$('.reel-tile');
  let shown = keys[0], hoverDelay;
  function showGame(key) {
    clearTimeout(hoverDelay);
    if (!stage || !films[key] || key === shown) return;
    shown = key;
    document.body.dataset.theme = key;
    for (const slide of $$('.slide')) {
      const active = slide.dataset.game === key;
      slide.classList.toggle('is-current', active);
      slide.inert = !active;
      if (active) slide.removeAttribute('aria-hidden');
      else slide.setAttribute('aria-hidden', 'true');
    }
    for (const tile of tiles) {
      if (tile.dataset.watch === key) tile.setAttribute('aria-current', 'true');
      else tile.removeAttribute('aria-current');
    }
  }
  function turn(amount) {
    const fromTile = tiles.includes(document.activeElement);
    const fromCta = document.activeElement.closest('.hero-actions');
    const next = (keys.indexOf(shown) + amount + keys.length) % keys.length;
    showGame(keys[next]);
    if (fromTile) tiles[next].focus({preventScroll:true});
    if (fromCta) $('.is-current .primary').focus({preventScroll:true});
  }
  if (stage) {
    const fromHash = () => {
      const key = keys.find(k => location.hash === '#' + k + '-project');
      if (key) {
        showGame(key);
        $('#works').scrollIntoView();
      }
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    $$('[data-turn]').forEach(btn => btn.addEventListener('click', () => turn(Number(btn.dataset.turn))));
    for (const tile of tiles) {
      tile.addEventListener('pointerenter', e => {
        if (e.pointerType !== 'mouse' || dialog.open || !matchMedia('(hover:hover)').matches) return;
        clearTimeout(hoverDelay);
        hoverDelay = setTimeout(() => showGame(tile.dataset.watch), 135);
      });
      tile.addEventListener('pointerleave', () => clearTimeout(hoverDelay));
      tile.addEventListener('focus', () => showGame(tile.dataset.watch));
    }
    document.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || $('dialog[open]') ||
          $('#works').getBoundingClientRect().top > innerHeight * .55 || $('#works').getBoundingClientRect().bottom < innerHeight * .45 ||
          e.target.closest('.casebook,footer') || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      turn(e.key === 'ArrowRight' ? 1 : -1);
    });
    let start;
    stage.addEventListener('touchstart', e => {
      start = e.touches.length === 1 ? e.touches[0] : null;
    }, {passive:true});
    stage.addEventListener('touchend', e => {
      if (!start || e.touches.length) return;
      const dx = e.changedTouches[0].clientX - start.clientX;
      const dy = e.changedTouches[0].clientY - start.clientY;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.6) turn(dx < 0 ? 1 : -1);
      start = null;
    }, {passive:true});
    const motes = $('.glints');
    for (let i=0; i<17; i++) {
      const dot = document.createElement('i');
      dot.style.cssText = 'left:' + ((i * 31 + 4) % 99) + '%;top:' + (38 + i * 43 % 61) + '%;animation-delay:-' + i * 1.19 + 's';
      motes.append(dot);
    }
    const updateNav = () => {
      const view = $('#works').getBoundingClientRect().top > innerHeight * .36 ? 'documents' : $('#cases').getBoundingClientRect().top < innerHeight * .36 ? 'cases' : 'works';
      for (const el of $$('[data-nav]')) {
        if (el.dataset.nav === view) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
      }
    };
    window.addEventListener('scroll', updateNav, {passive:true});
    updateNav();

    const tabs = $$('.case-option');
    $('.case-choices').setAttribute('role', 'tablist');
    function setCase(key) {
      tabs.forEach(t => {
        const current = t.dataset.case === key;
        const panel = $('#case-' + t.dataset.case);
        t.setAttribute('role', 'tab');
        t.setAttribute('aria-selected', current);
        t.setAttribute('aria-controls', panel.id);
        t.tabIndex = current ? 0 : -1;
        panel.setAttribute('role', 'tabpanel');
        panel.hidden = !current;
      });
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', e => {
        if (!normalClick(e)) return;
        e.preventDefault();
        setCase(tab.dataset.case);
      });
      tab.addEventListener('keydown', e => {
        const at = {ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1,' ':index}[e.key];
        if (at == null) return;
        e.preventDefault();
        setCase(tabs[at].dataset.case);
        tabs[at].focus();
      });
    });
    setCase(shown);
    $('[data-nav="cases"]').addEventListener('click',()=>setCase(shown));
  }

  // Keep exactly one video source alive, including when switching from a clip to a chapter.
  const fail = $('.play-error',dialog);
  const loading = $('.buffer',dialog);
  const choiceLinks = $$('.movie-choice');
  let lastSource, opener, loadingTimer, seekTo = 0, activeMark, revision = 0;
  function loadingState(on) {
    clearTimeout(loadingTimer);
    loading.hidden = true;
    if (on) loadingTimer = setTimeout(() => { loading.hidden = !dialog.open || !fail.hidden; }, 480);
  }
  function markTime() {
    const marks = [...chapters.children];
    const active = marks.filter(b => Number(b.dataset.time) <= film.currentTime + .04).at(-1);
    if (!active || activeMark === active) return;
    activeMark?.removeAttribute('aria-current');
    activeMark = active;
    active.setAttribute('aria-current', 'true');
    if (chapters.scrollWidth > chapters.clientWidth) {
      const a = active.getBoundingClientRect(), c = chapters.getBoundingClientRect();
      if (a.left < c.left || a.right > c.right) chapters.scrollLeft += a.left - c.left - 12;
    }
  }
  function play() {
    const ticket = revision;
    film.play().catch(err => {
      if (ticket !== revision || !dialog.open) return;
      loadingState(false);
      // When autoplay is restricted, the browser's native play control remains available.
      if (err.name !== 'AbortError' && err.name !== 'NotAllowedError') fail.hidden = false;
    });
  }
  function seek(seconds) {
    if (film.readyState >= 1) {
      film.currentTime = seconds;
      seekTo = 0;
    } else seekTo = seconds;
  }
  function openFilm(link) {
    const key = link.dataset.watch;
    const game = films[key];
    const start = Number(link.dataset.at || 0);
    if (!dialog.open) opener = link;
    lastSource = link;
    const name = game ? game.title : link.dataset.clip;
    if (game) showGame(key);
    revision++;
    film.pause();
    seekTo = start;
    activeMark = null;
    chapters.replaceChildren();
    fail.hidden = true;
    $('a',fail).href = link.href;
    dialog.classList.toggle('is-extra',!game);
    dialog.classList.toggle('is-portrait',key === 'tidewall' || link.hasAttribute('data-portrait'));
    dialog.style.setProperty('--ratio', link.dataset.ratio || '0.5625');
    $('#film-name').textContent = name;
    film.setAttribute('aria-label',name + '实机演示');
    $('.film-detail').href = game?.page || '#';
    film.poster = game ? 'media/covers/' + key + '-frame.webp' + new URL(link.href).search : $('img',link)?.src || '';
    if (game) {
      for (const [sec,label] of game.chapters) {
        const b=document.createElement('button');
        b.dataset.time=sec;
        const stamp=document.createElement('time');
        stamp.textContent='00:' + String(sec).padStart(2,'0');
        b.append(stamp,label);
        b.addEventListener('click', () => { seek(sec); play(); });
        chapters.append(b);
      }
    }
    choiceLinks.forEach(a => {
      if (a.dataset.watch === key) a.setAttribute('aria-current','true');
      else a.removeAttribute('aria-current');
    });
    if (!dialog.open) dialog.showModal();
    $('aside',dialog).scrollTop = 0;
    chapters.scrollLeft = 0;
    loadingState(true);
    film.src = link.href;
    play();
    markTime();
  }
  if (typeof dialog.showModal === 'function') {
    document.addEventListener('click',e => {
      const link = e.target.closest('a[data-watch],a[data-clip]');
      if (!link || !normalClick(e)) return;
      e.preventDefault();
      openFilm(link);
    });
    film.addEventListener('loadedmetadata', () => {
      if (!dialog.open) return;
      if (seekTo) seek(seekTo);
      if (film.videoHeight > film.videoWidth) dialog.style.setProperty('--ratio',String(film.videoWidth / film.videoHeight));
      markTime();
    });
    film.addEventListener('timeupdate',markTime);
    film.addEventListener('waiting', () => loadingState(true));
    ['playing','canplay','pause'].forEach(type=>film.addEventListener(type,()=>loadingState(false)));
    film.addEventListener('error', () => {
      if (!dialog.open || !film.getAttribute('src') || !film.error) return;
      loadingState(false);
      fail.hidden = false;
    });
    $('[data-close]').addEventListener('click',()=>dialog.close());
    $('[data-retry]').addEventListener('click',()=>openFilm(lastSource));
    dialog.addEventListener('click', e=>{ if (e.target===dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
      revision++;
      loadingState(false);
      film.pause();
      film.removeAttribute('src');
      film.removeAttribute('poster');
      film.load();
      if (opener?.matches('.reel-tile')) opener = $('.reel-tile[aria-current]');
      if (opener?.closest('[inert]')) opener = $('.slide.is-current .primary');
      opener?.focus({preventScroll:true});
    });
    dialog.addEventListener('keydown', e=>{
      if (e.target===film || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key===' ' && !e.target.closest('button,a')) {
        e.preventDefault();
        if (film.paused) play(); else film.pause();
      }
    });
    window.addEventListener('pagehide', () => { if (dialog.open) dialog.close(); });
  }

  const zoom = $('#zoom');
  if (typeof zoom.showModal === 'function') {
    for (const link of $$('.still,.ts-still')) {
      link.addEventListener('click', e => {
        if (!normalClick(e)) return;
        e.preventDefault();
        const img=$('img',zoom);
        img.src=link.href;
        img.alt=$('img',link).alt;
        zoom.showModal();
      });
    }
    zoom.addEventListener('click',e=>{ if (e.target===zoom || e.target.matches('img')) zoom.close(); });
  }
  const anchors = $$('.anchor-nav a[href^="#"]');
  if (anchors.length) {
    const sections = anchors.map(a => $(a.hash));
    const sync = () => {
      const nearEnd = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 20;
      let index=nearEnd?sections.length-1:Math.max(0,sections.findLastIndex(s=>s && s.getBoundingClientRect().top < 130));
      const active = anchors[index];
      if (active.hasAttribute('aria-current')) return;
      anchors.forEach(a=>a.removeAttribute('aria-current'));
      active.setAttribute('aria-current','location');
      const bar=active.parentNode;
      if (bar.scrollWidth > bar.offsetWidth) {
        bar.scrollLeft+=active.getBoundingClientRect().left-bar.getBoundingClientRect().left-bar.offsetWidth/2+active.offsetWidth/2;
      }
    };
    window.addEventListener('scroll',sync,{passive:true});
    window.addEventListener('resize',sync);
    sync();
  }
  const copy=$('[data-copy]');
  copy?.addEventListener('click',async()=>{
    const address=$('#email');
    try {
      await navigator.clipboard.writeText(address.textContent);
      $('#notice').textContent='邮箱地址已复制';
    } catch {
      const r=document.createRange();
      r.selectNodeContents(address);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(r);
      $('#notice').textContent='已选中邮箱，请复制';
    }
  });
})();
