(() => {
  "use strict";

  const STORAGE_KEY = "alvabourbon.musicArchive.v1";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const state = {
    songs: loadLocalSongs(),
    query: ""
  };

  const form = $("#song-form");
  const urlInput = $("#song-url");
  const platformPreview = $("#platform-preview");
  const songGrid = $("#song-grid");
  const emptyState = $("#empty-state");
  const template = $("#song-card-template");
  const toast = $("#toast");
  let toastTimer;

  function loadLocalSongs() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter(isValidStoredSong) : [];
    } catch {
      return [];
    }
  }

  async function loadPublishedSongs() {
    try {
      const response = await fetch(`./content.json?v=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) return;
      const payload = await response.json();
      const published = Array.isArray(payload.songs) ? payload.songs.filter(isValidStoredSong) : [];
      const known = new Set(published.map((song) => song.url));
      const localOnly = state.songs.filter((song) => !known.has(song.url));
      state.songs = [...published, ...localOnly];
      render();
    } catch {
      // Offline and local-file use continue with the browser's saved collection.
    }
  }

  function isValidStoredSong(song) {
    return song && typeof song.id === "string" && typeof song.url === "string";
  }

  function saveSongs() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.songs));
  }

  function normalizeUrl(value) {
    const withProtocol = /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
    const url = new URL(withProtocol);
    if (!/^https?:$/.test(url.protocol)) throw new Error("unsupported protocol");
    return url.toString();
  }

  function detectPlatform(value) {
    try {
      const host = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
      if (host.includes("music.apple.com")) return "Apple Music";
      if (host.includes("spotify.com")) return "Spotify";
      if (host.includes("youtube.com") || host === "youtu.be") return "YouTube";
      if (host.includes("soundcloud.com")) return "SoundCloud";
      if (host.includes("bandcamp.com")) return "Bandcamp";
      return host.split(".").slice(-2, -1)[0]?.toUpperCase() || "LINK";
    } catch {
      return "LINK";
    }
  }

  function defaultTitle(url) {
    try {
      const parsed = new URL(url);
      const tail = parsed.pathname.split("/").filter(Boolean).pop();
      return tail ? decodeURIComponent(tail).replace(/[-_]+/g, " ") : detectPlatform(url);
    } catch {
      return "Untitled Track";
    }
  }

  function embedUrl(song) {
    const url = new URL(song.url);
    const host = url.hostname.replace(/^www\./, "");

    if (host.includes("music.apple.com")) {
      return `https://embed.music.apple.com${url.pathname}${url.search}`;
    }
    if (host.includes("spotify.com")) {
      const parts = url.pathname.split("/").filter(Boolean);
      const start = parts[0] === "intl-zh" || parts[0]?.startsWith("intl-") ? 1 : 0;
      if (["track", "album", "playlist", "episode", "show"].includes(parts[start]) && parts[start + 1]) {
        return `https://open.spotify.com/embed/${parts[start]}/${parts[start + 1]}`;
      }
    }
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      if (id) return `https://www.youtube-nocookie.com/embed/${id}`;
    }
    if (host.includes("youtube.com")) {
      const id = url.searchParams.get("v");
      const list = url.searchParams.get("list");
      if (id) return `https://www.youtube-nocookie.com/embed/${id}`;
      if (list) return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`;
    }
    if (host.includes("soundcloud.com")) {
      return `https://w.soundcloud.com/player/?url=${encodeURIComponent(song.url)}&color=%238c2029&auto_play=false&hide_related=true&show_comments=false`;
    }
    return null;
  }

  function escapeText(value) {
    return String(value ?? "").trim();
  }

  function render() {
    songGrid.replaceChildren();
    const query = state.query.trim().toLocaleLowerCase("zh-CN");
    const visibleSongs = state.songs.filter((song) => {
      if (!query) return true;
      return [song.title, song.artist, song.note, song.mood, song.platform]
        .some((value) => String(value || "").toLocaleLowerCase("zh-CN").includes(query));
    });

    visibleSongs.forEach((song, index) => {
      const card = template.content.firstElementChild.cloneNode(true);
      const embed = embedUrl(song);
      card.dataset.id = song.id;
      $(".song-index", card).textContent = `AB �� ${String(index + 1).padStart(2, "0")}`;
      $(".song-platform", card).textContent = song.platform;
      $(".song-mood", card).textContent = `# ${song.mood || "δ����"}`;
      $(".song-title", card).textContent = song.title || "Untitled Track";
      $(".song-artist", card).textContent = song.artist || "Unknown artist";
      $(".song-note", card).textContent = song.note || "��δд��ע�͡�";
      $(".open-song", card).href = song.url;

      const playButton = $(".play-song", card);
      if (!embed) {
        playButton.textContent = "����������ת����";
        playButton.disabled = true;
      } else {
        playButton.addEventListener("click", () => toggleEmbed(card, song, embed));
      }

      $(".delete-song", card).addEventListener("click", () => removeSong(song.id));
      songGrid.append(card);
    });

    const isEmpty = state.songs.length === 0;
    emptyState.hidden = !isEmpty;
    songGrid.hidden = isEmpty;
    $("#catalogue-count").textContent = String(state.songs.length).padStart(2, "0");
    $("#collection-count").textContent = `${state.songs.length} �������걾`;

    if (!isEmpty && visibleSongs.length === 0) {
      const noResults = document.createElement("p");
      noResults.className = "empty-state";
      noResults.textContent = "Ŀ¼��û����������������Ŀ��";
      songGrid.append(noResults);
    }
  }

  function toggleEmbed(card, song, src) {
    const shell = $(".embed-shell", card);
    const button = $(".play-song", card);
    if (shell.hidden) {
      if (!shell.firstChild) {
        const iframe = document.createElement("iframe");
        iframe.src = src;
        iframe.title = `${song.title || "����"} ������`;
        iframe.loading = "lazy";
        iframe.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
        iframe.referrerPolicy = "strict-origin-when-cross-origin";
        shell.append(iframe);
      }
      shell.hidden = false;
      button.textContent = "���𲥷���";
    } else {
      shell.hidden = true;
      button.textContent = "չ��������";
    }
  }

  function removeSong(id) {
    const song = state.songs.find((item) => item.id === id);
    if (!song) return;
    if (!window.confirm(`�ӹݲ����Ƴ���${song.title || "Untitled Track"}����`)) return;
    state.songs = state.songs.filter((item) => item.id !== id);
    saveSongs();
    render();
    showToast("��Ŀ�Ѵӹݲ��Ƴ���������ʧ����ʱҲ��������һ���֡�");
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("show");
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    let url;
    try {
      url = normalizeUrl(String(data.get("url") || ""));
    } catch {
      $("#form-status").textContent = "��������Ч�� http(s) �������ӡ�";
      urlInput.focus();
      return;
    }

    const duplicate = state.songs.some((song) => song.url === url);
    if (duplicate) {
      $("#form-status").textContent = "���������Ѿ��ڹݲ��";
      showToast("���׸��Ѿ���������ˡ�");
      return;
    }

    const song = {
      id: self.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      url,
      title: escapeText(data.get("title")) || defaultTitle(url),
      artist: escapeText(data.get("artist")),
      mood: escapeText(data.get("mood")) || "δ����",
      note: escapeText(data.get("note")),
      platform: detectPlatform(url),
      createdAt: new Date().toISOString()
    };

    state.songs.unshift(song);
    saveSongs();
    form.reset();
    platformPreview.textContent = "LINK";
    $("#form-status").textContent = "�ѱ����ڵ�ǰ���������������Ŀ¼�������վ�����������ÿͼ��ɿ�����";
    render();
    showToast(`��${song.title}��������ݲء�`);
  });

  urlInput.addEventListener("input", () => {
    try {
      platformPreview.textContent = detectPlatform(normalizeUrl(urlInput.value));
    } catch {
      platformPreview.textContent = "LINK";
    }
  });

  $("#song-search").addEventListener("input", (event) => {
    state.query = event.currentTarget.value;
    render();
  });

  $("#export-button").addEventListener("click", () => {
    if (!state.songs.length) {
      showToast("�ݲ���Ϊ�գ���ʱû��Ŀ¼���Ե�����");
      return;
    }
    const payload = JSON.stringify({ archive: "AlvaBourbon Music Archive", exportedAt: new Date().toISOString(), songs: state.songs }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "content.json";
    link.click();
    URL.revokeObjectURL(link.href);
    showToast("����Ŀ¼�ѵ����������վ�������������ļ������滻 GitHub ҳ���е����ݲ����档 ");
  });

  $$('[data-focus-import]').forEach((button) => button.addEventListener("click", () => {
    urlInput.focus({ preventScroll: true });
    urlInput.scrollIntoView({ behavior: "smooth", block: "center" });
  }));

  const menuToggle = $(".menu-toggle");
  const nav = $("#main-nav");
  menuToggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    menuToggle.setAttribute("aria-expanded", String(open));
  });
  $$("a", nav).forEach((link) => link.addEventListener("click", () => {
    nav.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
  }));

  const ambience = $("#ambience-toggle");
  let audioContext;
  let ambienceNodes = [];
  ambience.addEventListener("click", () => {
    const enabled = ambience.getAttribute("aria-pressed") === "true";
    if (enabled) stopAmbience(); else startAmbience();
  });

  function startAmbience() {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    const master = audioContext.createGain();
    master.gain.value = .018;
    master.connect(audioContext.destination);
    [73.42, 110].forEach((frequency, i) => {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.type = i ? "sine" : "triangle";
      osc.frequency.value = frequency;
      gain.gain.value = i ? .35 : .55;
      osc.connect(gain).connect(master);
      osc.start();
      ambienceNodes.push(osc, gain);
    });
    ambienceNodes.push(master);
    ambience.setAttribute("aria-pressed", "true");
    ambience.lastChild.textContent = " ����";
  }

  function stopAmbience() {
    ambienceNodes.forEach((node) => { try { node.stop?.(); node.disconnect?.(); } catch {} });
    ambienceNodes = [];
    ambience.setAttribute("aria-pressed", "false");
    ambience.lastChild.textContent = " ��Ĭ";
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: .12 });
  $$(".reveal").forEach((element, index) => {
    element.style.transitionDelay = `${Math.min(index % 4, 3) * 80}ms`;
    observer.observe(element);
  });

  $("#year").textContent = new Date().getFullYear();
  render();
  loadPublishedSongs();
})();
