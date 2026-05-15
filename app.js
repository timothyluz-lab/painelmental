(() => {
  "use strict";

  const APP_VERSION = "5.1.0-refined";
  const KEY = "painelMentalPwa.v5.iosPremium";
  const LEGACY_KEYS = [
    "painelMentalPwa.v4.designPremium",
    "painelMentalPwa.v3.crencas",
    "painelMentalPwa.v2.premium",
    "painelMentalPwa.v1"
  ];

  const DEFAULT_STATE = {
    settings: {
      appName: "Painel Mental",
      subtitle: "",
      opening: "",
      theme: "auto",
      primary: "#7c3aed",
      accent: "#06b6d4",
      fontScale: 1,
      motion: "on",
      notifyEnabled: false,
      notifyTime: "08:00",
      tts: { voiceURI: "", rate: 0.96, pitch: 1, volume: 1 }
    },
    affirmations: [],
    beliefs: [],
    insights: [],
    board: [],
    themes: [],
    categories: [],
    practiceLog: [],
    recent: [],
    ui: { libraryTab: "affirmations", search: "", filters: {} },
    onboarded: false
  };

  let state = loadState();
  let route = "today";
  let activeFilters = {
    affirmations: { q: "", theme: "", category: "", favorite: false, sort: "recent" },
    beliefs: { q: "", theme: "", category: "", favorite: false, type: "", sort: "recent" },
    insights: { q: "", theme: "", category: "", favorite: false, sort: "recent" },
    board: { q: "", theme: "", category: "", favorite: false, sort: "recent" },
    global: ""
  };

  let voices = [];
  let queue = [];
  let queueIndex = 0;
  let currentUtterance = null;
  let playerState = { playing: false, paused: false, title: "", subtitle: "" };
  let slideshowIndex = 0;

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
  const main = $("#main");
  const sheetBackdrop = $("#sheetBackdrop");
  const sheetBody = $("#sheetBody");
  const sheetTitle = $("#sheetTitle");
  const sheetKicker = $("#sheetKicker");
  const miniPlayer = $("#miniPlayer");
  const toastEl = $("#toast");

  const icons = {
    plus: "i-plus", play: "i-play", pause: "i-pause", stop: "i-stop", next: "i-next", prev: "i-prev",
    quote: "i-quote", belief: "i-belief", bulb: "i-bulb", image: "i-image", search: "i-search",
    star: "i-star", edit: "i-edit", trash: "i-trash", tag: "i-tag", volume: "i-volume", upload: "i-upload", download: "i-download"
  };

  // ─── Utilities ───
  function esc(v = "") {
    return String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  }
  function id() { return crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  function todayIso() { return new Date().toISOString().slice(0, 10); }
  function nowIso() { return new Date().toISOString(); }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function deepMerge(target, source) {
    for (const key of Object.keys(source || {})) {
      if (source[key] && typeof source[key] === "object" && !Array.isArray(source[key])) {
        target[key] = deepMerge(target[key] || {}, source[key]);
      } else {
        target[key] = source[key];
      }
    }
    return target;
  }

  // ─── Debounce ───
  function debounce(fn, delay = 150) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  }

  // ─── List Limit (lazy rendering) ───
  const listLimit = { affirmations: 20, beliefs: 20, insights: 20 };

  // ─── IndexedDB for Images ───
  class ImageDB {
    constructor() {
      this.dbName = "painelmental-images";
      this.storeName = "images";
      this.version = 1;
      this._db = null;
    }
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, this.version);
        req.onupgradeneeded = () => { req.result.createObjectStore(this.storeName); };
        req.onsuccess = () => { this._db = req.result; resolve(this._db); };
        req.onerror = () => reject(req.error);
      });
    }
    async put(key, data) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).put(data, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    async get(key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readonly");
        const req = tx.objectStore(this.storeName).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    async delete(key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  }
  const imageDB = new ImageDB();

  // ─── Haptic Feedback ───
  function haptic(style = "light") {
    if (!navigator.vibrate) return;
    const patterns = { light: [8], medium: [15], heavy: [25], success: [10, 30, 10], error: [40, 20, 40] };
    navigator.vibrate(patterns[style] || patterns.light);
  }

  // ─── State Management ───
  function loadState() {
    try {
      let raw = localStorage.getItem(KEY);
      if (!raw) {
        for (const k of LEGACY_KEYS) {
          raw = localStorage.getItem(k);
          if (raw) break;
        }
      }
      const loaded = raw ? JSON.parse(raw) : {};
      const merged = deepMerge(clone(DEFAULT_STATE), loaded);
      merged.beliefs = merged.beliefs || merged.crencas || [];
      merged.insights = merged.insights || [];
      merged.themes = merged.themes || [];
      merged.categories = merged.categories || [];
      return merged;
    } catch {
      return clone(DEFAULT_STATE);
    }
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(state));
    applySettings();
  }

  function applySettings() {
    document.title = state.settings.appName || "Painel Mental";
    document.documentElement.dataset.theme = state.settings.theme || "auto";
    document.documentElement.dataset.motion = state.settings.motion || "on";
    document.documentElement.style.setProperty("--primary", state.settings.primary || "#7c3aed");
    document.documentElement.style.setProperty("--accent", state.settings.accent || "#06b6d4");
    document.documentElement.style.setProperty("--fs", state.settings.fontScale || 1);
    $("meta[name='theme-color']")?.setAttribute("content", state.settings.theme === "light" ? "#f5f5f7" : "#000000");
  }

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    haptic("light");
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  function hIcon(name, cls = "") {
    return `<span class="i ${icons[name] || name} ${cls}" aria-hidden="true"></span>`;
  }

  // ─── Skeleton Loading ───
  function renderSkeleton() {
    const card = `<div class="skeleton-card"><div class="skeleton-line short"></div><div class="skeleton-line medium"></div><div class="skeleton-line"></div></div>`;
    main.innerHTML = `<section class="view"><div class="grid two" style="margin-top:16px">${card}${card}${card}</div></section>`;
  }

  // ─── Routing ───
  function setRoute(next) {
    route = next;
    $$("#bottomNav button").forEach(b => b.classList.toggle("active", b.dataset.route === route));
    haptic("light");
    renderSkeleton();
    setTimeout(() => { render(); window.scrollTo({ top: 0, behavior: "smooth" }); }, 60);
  }

  function render() {
    applySettings();
    if (route === "today") renderToday();
    if (route === "practice") renderPractice();
    if (route === "library") renderLibrary();
    if (route === "board") renderBoard();
    if (route === "settings") renderSettings();
    renderMiniPlayer();
    loadIdbImages();
  }

  function randomOf(arr) {
    return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null;
  }

  function dailyOf(arr) {
    if (!arr.length) return null;
    const day = todayIso();
    let hash = 0;
    for (let i = 0; i < day.length; i++) { hash = ((hash << 5) - hash) + day.charCodeAt(i); hash |= 0; }
    return arr[Math.abs(hash) % arr.length];
  }

  function stats() {
    return {
      affirmations: state.affirmations.length,
      beliefs: state.beliefs.length,
      insights: state.insights.length,
      board: state.board.length,
      themes: state.themes.length,
      categories: state.categories.length,
      practices: state.practiceLog.length,
      streak: calcStreak()
    };
  }

  function calcStreak() {
    const days = new Set(state.practiceLog.map(x => x.date));
    let count = 0;
    const d = new Date();
    for (;;) {
      const iso = d.toISOString().slice(0, 10);
      if (!days.has(iso)) break;
      count++;
      d.setDate(d.getDate() - 1);
    }
    return count;
  }


  // ─── Render: Today (Compact Hero + Horizontal Stats) ───
  function renderToday() {
    const s = stats();
    const aff = dailyOf(state.affirmations);
    const belief = randomOf(state.beliefs);
    const insight = randomOf(state.insights);
    const img = randomOf(state.board);
    const dateLabel = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "short" });
    const greeting = getGreeting();

    main.innerHTML = `
      <section class="view">
        <article class="hero-card">
          <div class="hero-content">
            <p class="hero-date">${dateLabel}</p>
            <h1 class="hero-title">${esc(greeting)}</h1>
            ${state.settings.opening ? `<p class="hero-sub">${esc(state.settings.opening)}</p>` : `<p class="hero-sub">Seu espaço de reprogramação mental.</p>`}
            <div class="hero-actions">
              <button class="primary-btn" data-action="start-quick">${hIcon("play")}Praticar</button>
              <button class="ghost-btn" data-action="speak-today">${hIcon("volume")}Ouvir</button>
            </div>
          </div>
        </article>

        <div class="stat-row">
          <div class="stat"><strong>${s.affirmations}</strong><small>Afirmações</small></div>
          <div class="stat"><strong>${s.beliefs}</strong><small>Crenças</small></div>
          <div class="stat"><strong>${s.insights}</strong><small>Insights</small></div>
          <div class="stat"><strong>${s.streak}</strong><small>Sequência</small></div>
          <div class="stat"><strong>${s.board}</strong><small>Imagens</small></div>
        </div>

        ${(aff || belief || insight || img) ? `
        <section class="section">
          <div class="section-head">
            <div><h2>Destaques de hoje</h2></div>
            <button class="ghost-btn" data-action="log-practice">${hIcon("star")}Registrar</button>
          </div>
          <div class="grid two">
            ${aff ? affirmationCard(aff, true) : ""}
            ${belief ? beliefCard(belief, true) : ""}
            ${insight ? insightCard(insight, true) : ""}
            ${img ? imageHighlight(img) : ""}
          </div>
        </section>` : `
        <div class="empty section">
          <div class="empty-icon">${hIcon("plus", "i-lg")}</div>
          <h3>Comece por aqui</h3>
          <p>Adicione afirmações, crenças ou insights para criar seu painel mental personalizado.</p>
          <button class="primary-btn" data-action="add-affirmation">${hIcon("plus")}Primeira afirmação</button>
        </div>`}
      </section>`;
  }

  function getGreeting() {
    const h = new Date().getHours();
    const name = state.settings.appName || "Painel Mental";
    if (h < 12) return `Bom dia`;
    if (h < 18) return `Boa tarde`;
    return `Boa noite`;
  }

  // ─── Render: Practice ───
  function renderPractice() {
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Praticar", "")}
        <div class="grid two">
          ${practiceCard("Rápida", "2 min", "3 afirmações + 1 insight", "start-quick", "play")}
          ${practiceCard("Profunda", "10 min", "Crença + afirmações + visualização", "start-deep", "belief")}
          ${practiceCard("Ouvir tudo", "Áudio", "TTS com vozes pt-BR", "speak-filtered-affirmations", "volume")}
          ${practiceCard("Crenças", "Foco", "Leia e ouça crenças em transição", "speak-beliefs", "belief")}
          ${practiceCard("Slideshow", "Visual", "Imagens do board em tela cheia", "start-slideshow", "image")}
          ${practiceCard("Noturna", "Calma", "Ritmo lento, tema escuro", "night-session", "star")}
        </div>

        <section class="section">
          <div class="section-head"><div><h2>Progresso</h2></div></div>
          <div class="stat-row">
            <div class="stat"><strong>${state.practiceLog.length}</strong><small>Total</small></div>
            <div class="stat"><strong>${calcStreak()}</strong><small>Sequência</small></div>
            <div class="stat"><strong>${new Set(state.practiceLog.map(x => x.date)).size}</strong><small>Dias</small></div>
          </div>
        </section>
      </section>`;
  }

  function practiceCard(title, time, desc, action, icon) {
    return `<article class="card">
      <p class="kicker">${esc(time)}</p>
      <h3>${hIcon(icon)} ${esc(title)}</h3>
      <p>${esc(desc)}</p>
      <div class="card-actions"><button class="primary-btn" data-action="${action}">${hIcon("play")}Iniciar</button></div>
    </article>`;
  }


  // ─── Render: Library ───
  function renderLibrary() {
    const tab = state.ui.libraryTab || "affirmations";
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Biblioteca", "")}
        <div class="segmented" role="tablist">
          ${seg("affirmations", "Afirmações", "quote", tab)}
          ${seg("beliefs", "Crenças", "belief", tab)}
          ${seg("insights", "Insights", "bulb", tab)}
          ${seg("themes", "Temas", "tag", tab)}
          ${seg("categories", "Categorias", "tag", tab)}
          ${seg("search", "Busca", "search", tab)}
        </div>
        <div id="libraryContent">${renderLibraryContent(tab)}</div>
      </section>`;
  }

  function seg(name, label, icon, tab) {
    return `<button class="chip ${tab === name ? "active" : ""}" data-library-tab="${name}">${hIcon(icon)}${label}</button>`;
  }

  function renderLibraryContent(tab) {
    if (tab === "affirmations") return listAffirmations();
    if (tab === "beliefs") return listBeliefs();
    if (tab === "insights") return listInsights();
    if (tab === "themes") return listThemes();
    if (tab === "categories") return listCategories();
    if (tab === "search") return globalSearch();
    return "";
  }

  function filterToolbar(kind, extra = "") {
    const f = activeFilters[kind];
    return `<div class="section">
      <div class="search-row">
        <label class="search">
          ${hIcon("search")}
          <input type="search" data-filter-q="${kind}" value="${esc(f.q)}" placeholder="Buscar..." />
        </label>
        <button class="chip ${f.favorite ? "active" : ""}" data-filter-fav="${kind}">${hIcon("star")}Fav</button>
        ${extra}
      </div>
      <div class="filters" style="margin-top:8px">
        ${selectChip(kind, "theme", "Temas", state.themes, f.theme)}
        ${selectChip(kind, "category", "Categorias", state.categories, f.category)}
        ${selectChip(kind, "sort", "Ordem", ["recent|Recentes", "old|Antigos", "title|Título", "favorite|Favoritos"], f.sort)}
      </div>
    </div>`;
  }

  function selectChip(kind, field, placeholder, values, selected) {
    const opts = [`<option value="">${placeholder}</option>`].concat(values.map(v => {
      let value = v, label = v;
      if (String(v).includes("|")) [value, label] = String(v).split("|");
      return `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`;
    }));
    return `<select class="chip" data-filter-select="${kind}:${field}">${opts.join("")}</select>`;
  }

  function listAffirmations() {
    const allFiltered = filterItems(state.affirmations, activeFilters.affirmations);
    const limit = listLimit.affirmations;
    const items = allFiltered.slice(0, limit);
    const remaining = allFiltered.length - items.length;
    return `
      <div class="section-head" style="margin-top:14px">
        <div><h2>Afirmações</h2></div>
        <div class="title-actions">
          <button class="ghost-btn" data-action="bulk-affirmations">${hIcon("upload")}Massa</button>
          <button class="primary-btn" data-action="add-affirmation">${hIcon("plus")}Nova</button>
        </div>
      </div>
      ${filterToolbar("affirmations")}
      ${items.length ? `<div class="grid two section">${items.map(x => affirmationCard(x)).join("")}</div>${remaining > 0 ? `<button class="load-more-btn" data-action="load-more-affirmations">Ver mais (${remaining} restantes)</button>` : ""}` : emptyState("quote", "Nenhuma afirmação", "Inclua uma afirmação ou use inclusão em massa.", "Criar afirmação", "add-affirmation")}`;
  }

  function listBeliefs() {
    const f = activeFilters.beliefs;
    const extra = `<select class="chip" data-filter-select="beliefs:type">
      <option value="">Tipo</option>
      <option value="limitante" ${f.type === "limitante" ? "selected" : ""}>Limitante</option>
      <option value="transicao" ${f.type === "transicao" ? "selected" : ""}>Transição</option>
      <option value="fortalecedora" ${f.type === "fortalecedora" ? "selected" : ""}>Fortalecedora</option>
    </select>`;
    const allFiltered = filterItems(state.beliefs, f);
    const limit = listLimit.beliefs;
    const items = allFiltered.slice(0, limit);
    const remaining = allFiltered.length - items.length;
    return `
      <div class="section-head" style="margin-top:14px">
        <div><h2>Crenças</h2></div>
        <div class="title-actions">
          <button class="ghost-btn" data-action="bulk-beliefs">${hIcon("upload")}Massa</button>
          <button class="primary-btn" data-action="add-belief">${hIcon("plus")}Nova</button>
        </div>
      </div>
      ${filterToolbar("beliefs", extra)}
      ${items.length ? `<div class="grid two section">${items.map(x => beliefCard(x)).join("")}</div>${remaining > 0 ? `<button class="load-more-btn" data-action="load-more-beliefs">Ver mais (${remaining} restantes)</button>` : ""}` : emptyState("belief", "Nenhuma crença", "Mapeie uma crença limitante e sua substituta.", "Mapear crença", "add-belief")}`;
  }

  function listInsights() {
    const allFiltered = filterItems(state.insights, activeFilters.insights);
    const limit = listLimit.insights;
    const items = allFiltered.slice(0, limit);
    const remaining = allFiltered.length - items.length;
    return `
      <div class="section-head" style="margin-top:14px">
        <div><h2>Insights</h2></div>
        <div class="title-actions">
          <button class="ghost-btn" data-action="bulk-insights">${hIcon("upload")}Massa</button>
          <button class="primary-btn" data-action="add-insight">${hIcon("plus")}Novo</button>
        </div>
      </div>
      ${filterToolbar("insights")}
      ${items.length ? `<div class="grid two section">${items.map(x => insightCard(x)).join("")}</div>${remaining > 0 ? `<button class="load-more-btn" data-action="load-more-insights">Ver mais (${remaining} restantes)</button>` : ""}` : emptyState("bulb", "Nenhum insight", "Guarde ideias e lembretes para revisitar.", "Criar insight", "add-insight")}`;
  }

  function listThemes() {
    const themes = unique([...state.themes, ...allItems().map(x => x.theme).filter(Boolean)]);
    return `
      <div class="section-head" style="margin-top:14px">
        <div><h2>Temas</h2></div>
        <button class="primary-btn" data-action="add-theme">${hIcon("plus")}Novo</button>
      </div>
      ${themes.length ? `<div class="grid two section">${themes.map(t => taxonomyCard(t, "theme")).join("")}</div>` : emptyState("tag", "Nenhum tema", "Crie temas para organizar por áreas da vida.", "Criar tema", "add-theme")}`;
  }

  function listCategories() {
    const cats = unique([...state.categories, ...allItems().map(x => x.category).filter(Boolean)]);
    return `
      <div class="section-head" style="margin-top:14px">
        <div><h2>Categorias</h2></div>
        <button class="primary-btn" data-action="add-category">${hIcon("plus")}Nova</button>
      </div>
      ${cats.length ? `<div class="grid two section">${cats.map(t => taxonomyCard(t, "category")).join("")}</div>` : emptyState("tag", "Nenhuma categoria", "Categorias ajudam a filtrar com mais precisão.", "Criar", "add-category")}`;
  }

  function globalSearch() {
    const q = activeFilters.global;
    const affs = q ? filterItems(state.affirmations, { q, sort: "recent" }) : [];
    const beliefs = q ? filterItems(state.beliefs, { q, sort: "recent" }) : [];
    const insights = q ? filterItems(state.insights, { q, sort: "recent" }) : [];
    const board = q ? filterItems(state.board, { q, sort: "recent" }) : [];
    const total = affs.length + beliefs.length + insights.length + board.length;
    return `
      <div class="section">
        <label class="search">
          ${hIcon("search")}
          <input type="search" id="globalSearch" value="${esc(q)}" placeholder="Buscar em tudo..." autofocus />
        </label>
      </div>
      ${q ? `
        <p style="margin:10px 0;color:var(--muted);font-size:.8rem;font-weight:600">${total} resultado(s)</p>
        <div class="grid two">
          ${affs.map(x => affirmationCard(x, true)).join("")}
          ${beliefs.map(x => beliefCard(x, true)).join("")}
          ${insights.map(x => insightCard(x, true)).join("")}
          ${board.map(x => imageHighlight(x)).join("")}
        </div>` : emptyState("search", "Busca global", "Pesquise em afirmações, crenças, insights e imagens.", "", "")}`;
  }


  // ─── Render: Board ───
  function renderBoard() {
    const items = filterItems(state.board, activeFilters.board);
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Visual Board", "")}
        ${filterToolbar("board")}
        ${items.length ? `<div class="board-grid section">${items.map(imageCard).join("")}</div>` : emptyState("image", "Board vazio", "Adicione imagens que representem seus objetivos e sonhos.", "Adicionar imagem", "add-image")}
      </section>`;
  }

  // ─── Render: Settings ───
  function renderSettings() {
    const s = state.settings;
    const ptbrVoices = getPtBrVoices();
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Ajustes", "")}
        <div class="grid two">
          <section class="card">
            <h3>Identidade</h3>
            <div class="form-grid">
              ${field("appName", "Nome do app", s.appName)}
              ${field("subtitle", "Subtítulo", s.subtitle)}
              ${textarea("opening", "Frase de abertura", s.opening)}
            </div>
          </section>

          <section class="card">
            <h3>Aparência</h3>
            <div class="form-grid">
              <div class="field"><label>Tema</label><select id="themeField">
                ${opt("auto", "Automático", s.theme)}
                ${opt("light", "Claro", s.theme)}
                ${opt("dark", "Escuro AMOLED", s.theme)}
              </select></div>
              <div class="field"><label>Movimento</label><select id="motionField">
                ${opt("on", "Animações ligadas", s.motion)}
                ${opt("off", "Reduzir movimento", s.motion)}
              </select></div>
              <div class="field"><label>Cor principal</label><div class="color-row">
                ${["#7c3aed","#6366f1","#2563eb","#06b6d4","#10b981","#f59e0b","#ef4444","#ec4899","#111827","#000000"].map(c => `<button class="color-dot ${s.primary === c ? "active" : ""}" style="background:${c}" data-color="${c}" aria-label="Cor ${c}"></button>`).join("")}
              </div></div>
              <div class="field"><label>Fonte: ${Math.round((s.fontScale || 1) * 100)}%</label><input id="fontScaleField" type="range" min=".88" max="1.15" step=".01" value="${s.fontScale}"></div>
            </div>
          </section>

          <section class="card">
            <h3>Voz (TTS)</h3>
            <div class="form-grid">
              <div class="field"><label>Voz pt-BR</label><select id="ttsVoiceField">
                <option value="">Padrão do sistema</option>
                ${ptbrVoices.map(v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === s.tts.voiceURI ? "selected" : ""}>${esc(v.name)}</option>`).join("")}
              </select></div>
              <div class="form-row">
                <div class="field"><label>Velocidade</label><input id="ttsRateField" type="range" min=".65" max="1.35" step=".01" value="${s.tts.rate}"></div>
                <div class="field"><label>Tom</label><input id="ttsPitchField" type="range" min=".7" max="1.3" step=".01" value="${s.tts.pitch}"></div>
              </div>
              <div class="field"><label>Volume</label><input id="ttsVolumeField" type="range" min=".2" max="1" step=".05" value="${s.tts.volume}"></div>
              <button class="primary-btn" data-action="test-tts">${hIcon("volume")}Testar</button>
            </div>
          </section>

          <section class="card">
            <h3>Dados</h3>
            <p>Tudo fica local. Sem login ou rastreamento.</p>
            <div class="card-actions">
              <button class="primary-btn" data-action="export-all">${hIcon("download")}Exportar</button>
              <button class="ghost-btn" data-action="import-json">${hIcon("upload")}Importar</button>
              <input id="importFile" type="file" accept="application/json" hidden>
              <button class="danger-btn" data-action="wipe">${hIcon("trash")}Apagar</button>
            </div>
          </section>

          <section class="card">
            <h3>Lembrete diário</h3>
            <p>Receba uma notificação às 8h com sua afirmação do dia.</p>
            <div class="card-actions">
              <button class="${s.notifyEnabled ? "danger-btn" : "primary-btn"}" data-action="toggle-notify">${s.notifyEnabled ? "Desativar" : "Ativar"} lembrete</button>
            </div>
          </section>
        </div>

        <section class="section">
          <p style="text-align:center;color:var(--subtle);font-size:.7rem;font-weight:600">Painel Mental ${APP_VERSION}</p>
        </section>
      </section>`;
  }


  // ─── Component Helpers ───
  function screenTitle(title, desc = "", actions = "") {
    return `<header class="screen-title">
      <div><h1>${esc(title)}</h1>${desc ? `<p>${esc(desc)}</p>` : ""}</div>
      ${actions ? `<div class="title-actions">${actions}</div>` : ""}
    </header>`;
  }

  function emptyState(icon, title, text, btnText, action) {
    return `<div class="empty section">
      <div class="empty-icon">${hIcon(icon, "i-lg")}</div>
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      ${btnText ? `<button class="primary-btn" data-action="${action}">${hIcon("plus")}${esc(btnText)}</button>` : ""}
    </div>`;
  }

  function meta(item) {
    return `<div class="meta">
      ${item.theme ? `<span class="pill theme">${esc(item.theme)}</span>` : ""}
      ${item.category ? `<span class="pill">${esc(item.category)}</span>` : ""}
      ${(item.tags || []).slice(0, 3).map(t => `<span class="pill">#${esc(t)}</span>`).join("")}
      ${item.favorite ? `<span class="pill theme">${hIcon("star")}</span>` : ""}
    </div>`;
  }

  function affirmationCard(item, compact = false) {
    return `<article class="card card--affirmation">
      <p class="kicker">Afirmação</p>
      <div class="quote-text">${esc(item.text || "")}</div>
      ${meta(item)}
      <div class="card-actions">
        <button class="primary-btn" data-speak-affirmation="${item.id}">${hIcon("volume")}</button>
        ${compact ? "" : `
          <button class="ghost-btn" data-fav="affirmations:${item.id}">${hIcon("star")}</button>
          <button class="ghost-btn" data-edit="affirmation:${item.id}">${hIcon("edit")}</button>
          <button class="danger-btn" data-del="affirmations:${item.id}">${hIcon("trash")}</button>
        `}
      </div>
    </article>`;
  }

  function beliefCard(item, compact = false) {
    const intensity = Math.max(0, Math.min(10, Number(item.intensity || 0))) * 10;
    return `<article class="card card--belief">
      <p class="kicker">Crença · ${esc(labelBeliefType(item.type))}</p>
      <div class="belief-pair">
        <div class="belief-line"><b>Atual</b>${esc(item.current || "—")}</div>
        <div class="belief-line"><b>Nova</b>${esc(item.newBelief || "—")}</div>
      </div>
      <div class="intensity"><span style="width:${intensity}%"></span></div>
      ${meta(item)}
      <div class="card-actions">
        <button class="primary-btn" data-speak-belief="${item.id}">${hIcon("volume")}</button>
        ${compact ? "" : `
          <button class="ghost-btn" data-fav="beliefs:${item.id}">${hIcon("star")}</button>
          <button class="ghost-btn" data-edit="belief:${item.id}">${hIcon("edit")}</button>
          <button class="danger-btn" data-del="beliefs:${item.id}">${hIcon("trash")}</button>
        `}
      </div>
    </article>`;
  }

  function insightCard(item, compact = false) {
    return `<article class="card card--insight">
      <p class="kicker">Insight</p>
      <h3>${esc(item.title || "")}</h3>
      <p>${esc((item.text || "").slice(0, 120))}${(item.text || "").length > 120 ? "..." : ""}</p>
      ${meta(item)}
      <div class="card-actions">
        <button class="primary-btn" data-speak-insight="${item.id}">${hIcon("volume")}</button>
        ${compact ? "" : `
          <button class="ghost-btn" data-fav="insights:${item.id}">${hIcon("star")}</button>
          <button class="ghost-btn" data-edit="insight:${item.id}">${hIcon("edit")}</button>
          <button class="danger-btn" data-del="insights:${item.id}">${hIcon("trash")}</button>
        `}
      </div>
    </article>`;
  }

  function imageCard(item) {
    const src = item.image && item.image.startsWith("idb:") ? "" : (item.image || "");
    const idbKey = item.image && item.image.startsWith("idb:") ? item.id : null;
    return `<article class="card board-card">
      <img class="board-img" ${src ? `src="${src}"` : ""} ${idbKey ? `data-idb-src="${idbKey}"` : ""} alt="${esc(item.title || "Imagem")}" loading="lazy">
      <div class="board-body">
        <h3>${esc(item.title || "")}</h3>
        ${meta(item)}
        <div class="card-actions">
          <button class="primary-btn" data-view-image="${item.id}">${hIcon("image")}</button>
          <button class="ghost-btn" data-fav="board:${item.id}">${hIcon("star")}</button>
          <button class="ghost-btn" data-edit="image:${item.id}">${hIcon("edit")}</button>
          <button class="danger-btn" data-del="board:${item.id}">${hIcon("trash")}</button>
        </div>
      </div>
    </article>`;
  }

  function imageHighlight(item) {
    const src = item.image && item.image.startsWith("idb:") ? "" : (item.image || "");
    const idbKey = item.image && item.image.startsWith("idb:") ? item.id : null;
    return `<article class="card board-card">
      <img class="board-img" ${src ? `src="${src}"` : ""} ${idbKey ? `data-idb-src="${idbKey}"` : ""} alt="${esc(item.title || "")}" loading="lazy">
      <div class="board-body"><h3>${esc(item.title || "Visual")}</h3></div>
    </article>`;
  }

  function loadIdbImages() {
    $$("[data-idb-src]").forEach(async img => {
      const key = img.dataset.idbSrc;
      try {
        const data = await imageDB.get(key);
        if (data) img.src = data;
      } catch {
        const item = state.board.find(x => x.id === key);
        if (item && item.image && !item.image.startsWith("idb:")) img.src = item.image;
      }
    });
  }

  function taxonomyCard(name, type) {
    const counts = state.affirmations.filter(x => x[type] === name).length
      + state.beliefs.filter(x => x[type] === name).length
      + state.insights.filter(x => x[type] === name).length
      + state.board.filter(x => x[type] === name).length;
    return `<article class="card">
      <p class="kicker">${type === "theme" ? "Tema" : "Categoria"}</p>
      <h3>${esc(name)}</h3>
      <p>${counts} item(ns)</p>
      <div class="card-actions">
        <button class="ghost-btn" data-tax-filter="${type}:${esc(name)}">${hIcon("search")}</button>
        <button class="danger-btn" data-tax-delete="${type}:${esc(name)}">${hIcon("trash")}</button>
      </div>
    </article>`;
  }

  function labelBeliefType(t) {
    return ({ limitante: "limitante", transicao: "transição", fortalecedora: "fortalecedora" })[t] || "revisão";
  }

  function allItems() { return [...state.affirmations, ...state.beliefs, ...state.insights, ...state.board]; }

  function unique(values) {
    return [...new Set(values.map(x => String(x || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }


  // ─── Filtering & Sorting ───
  function filterItems(items, f = {}) {
    let out = [...items];
    const q = String(f.q || "").toLowerCase().trim();
    if (q) {
      out = out.filter(x => [
        x.title, x.text, x.current, x.newBelief, x.trigger, x.root, x.script,
        x.description, x.theme, x.category, (x.tags || []).join(" ")
      ].join(" ").toLowerCase().includes(q));
    }
    if (f.theme) out = out.filter(x => x.theme === f.theme);
    if (f.category) out = out.filter(x => x.category === f.category);
    if (f.favorite) out = out.filter(x => x.favorite);
    if (f.type) out = out.filter(x => x.type === f.type);
    const sort = f.sort || "recent";
    out.sort((a, b) => {
      if (sort === "old") return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      if (sort === "title") return String(a.title || a.current || "").localeCompare(String(b.title || b.current || ""), "pt-BR");
      if (sort === "favorite") return Number(b.favorite) - Number(a.favorite) || new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
      return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
    });
    return out;
  }

  // ─── Sheet / Modal ───
  function openSheet(title, kicker, html) {
    sheetTitle.textContent = title;
    sheetKicker.textContent = kicker;
    sheetBody.innerHTML = html;
    sheetBackdrop.hidden = false;
    haptic("medium");
    setTimeout(() => sheetBody.querySelector("input, textarea, select, button")?.focus(), 80);
  }

  function closeSheet() {
    sheetBackdrop.hidden = true;
    sheetBody.innerHTML = "";
  }

  // ─── Form Helpers ───
  function opt(value, label, selected) {
    return `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`;
  }
  function field(name, label, value = "", type = "text") {
    return `<div class="field"><label>${esc(label)}</label><input name="${name}" id="${name}Field" type="${type}" value="${esc(value)}"></div>`;
  }
  function textarea(name, label, value = "") {
    return `<div class="field"><label>${esc(label)}</label><textarea name="${name}" id="${name}Field">${esc(value)}</textarea></div>`;
  }
  function taxFields(item = {}) {
    return `<div class="form-row">
      ${field("theme", "Tema", item.theme || "")}
      ${field("category", "Categoria", item.category || "")}
    </div>
    ${field("tags", "Tags (vírgula)", (item.tags || []).join(", "))}`;
  }

  // ─── Form Sheets ───
  function affirmationForm(item = null) {
    openSheet(item ? "Editar afirmação" : "Nova afirmação", "Afirmações", `
      <form class="form-grid" id="affirmationForm">
        <input type="hidden" name="id" value="${esc(item?.id || "")}">
        ${field("title", "Título (opcional)", item?.title || "")}
        ${textarea("text", "Texto da afirmação", item?.text || "")}
        ${taxFields(item || {})}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${hIcon("plus")}Salvar</button>
      </form>`);
  }

  function bulkAffirmationsForm() {
    openSheet("Importar em massa", "Afirmações", `
      <form class="form-grid" id="bulkAffirmationsForm">
        <div class="field"><label>Uma afirmação por linha</label><textarea name="bulk" style="min-height:180px" placeholder="Eu ajo com calma e firmeza.&#10;Minha mente trabalha a meu favor."></textarea></div>
        <div class="form-row">${field("theme", "Tema", "")}${field("category", "Categoria", "")}</div>
        ${field("tags", "Tags", "")}
        <div class="field"><label>Separação</label><select name="mode">
          <option value="lines">Uma por linha</option>
          <option value="blocks">Blocos (linha em branco)</option>
          <option value="semicolon">Ponto e vírgula</option>
        </select></div>
        <button class="primary-btn" type="submit">${hIcon("upload")}Importar</button>
      </form>`);
  }

  function beliefForm(item = null) {
    openSheet(item ? "Editar crença" : "Nova crença", "Crenças", `
      <form class="form-grid" id="beliefForm">
        <input type="hidden" name="id" value="${esc(item?.id || "")}">
        ${field("title", "Título", item?.title || "")}
        <div class="field"><label>Tipo</label><select name="type">
          ${opt("limitante", "Limitante", item?.type || "transicao")}
          ${opt("transicao", "Em transição", item?.type || "transicao")}
          ${opt("fortalecedora", "Fortalecedora", item?.type || "transicao")}
        </select></div>
        ${textarea("current", "Crença atual", item?.current || "")}
        ${textarea("newBelief", "Nova crença", item?.newBelief || "")}
        ${textarea("trigger", "Gatilho / situação", item?.trigger || "")}
        ${textarea("root", "Crença raiz", item?.root || "")}
        ${textarea("evidenceOld", "Evidências contra a antiga", item?.evidenceOld || "")}
        ${textarea("evidenceNew", "Evidências da nova", item?.evidenceNew || "")}
        ${textarea("script", "Script de instalação", item?.script || "")}
        <div class="field"><label>Intensidade: <span id="intLabel">${item?.intensity || 5}</span>/10</label><input name="intensity" id="intensityInput" type="range" min="0" max="10" step="1" value="${item?.intensity || 5}"></div>
        ${taxFields(item || {})}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${hIcon("plus")}Salvar</button>
      </form>`);
  }

  function bulkBeliefsForm() {
    openSheet("Crenças em massa", "Importação", `
      <form class="form-grid" id="bulkBeliefsForm">
        <div class="field"><label>Formato: antiga => nova</label><textarea name="bulk" style="min-height:180px" placeholder="Eu sempre procrastino => Eu começo pequeno&#10;Não consigo => Eu aprendo e evoluo"></textarea></div>
        <div class="form-row">${field("theme", "Tema", "")}${field("category", "Categoria", "")}</div>
        ${field("tags", "Tags", "")}
        <button class="primary-btn" type="submit">${hIcon("upload")}Importar</button>
      </form>`);
  }

  function insightForm(item = null) {
    openSheet(item ? "Editar insight" : "Novo insight", "Insights", `
      <form class="form-grid" id="insightForm">
        <input type="hidden" name="id" value="${esc(item?.id || "")}">
        ${field("title", "Título", item?.title || "")}
        ${textarea("text", "Texto do insight", item?.text || "")}
        ${taxFields(item || {})}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${hIcon("plus")}Salvar</button>
      </form>`);
  }

  function bulkInsightsForm() {
    openSheet("Insights em massa", "Importação", `
      <form class="form-grid" id="bulkInsightsForm">
        <div class="field"><label>Um por linha ou bloco</label><textarea name="bulk" style="min-height:180px" placeholder="Disciplina começa quando a ação é pequena.&#10;&#10;A mente acredita em repetição, não promessa."></textarea></div>
        <div class="form-row">${field("theme", "Tema", "")}${field("category", "Categoria", "")}</div>
        ${field("tags", "Tags", "")}
        <div class="field"><label>Separação</label><select name="mode"><option value="blocks">Blocos</option><option value="lines">Linhas</option></select></div>
        <button class="primary-btn" type="submit">${hIcon("upload")}Importar</button>
      </form>`);
  }

  function imageForm(item = null) {
    openSheet(item ? "Editar imagem" : "Nova imagem", "Visual Board", `
      <form class="form-grid" id="imageForm">
        <input type="hidden" name="id" value="${esc(item?.id || "")}">
        ${field("title", "Título", item?.title || "")}
        ${textarea("description", "Descrição", item?.description || "")}
        ${taxFields(item || {})}
        <div class="field"><label>Imagem</label><input name="image" type="file" accept="image/*" ${item ? "" : "required"}></div>
        ${item?.image ? `<img class="board-img" src="${item.image}" alt="Atual" style="max-height:140px;width:auto;margin:0 auto">` : ""}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${hIcon("plus")}Salvar</button>
      </form>`);
  }

  function taxonomyForm(type) {
    openSheet(type === "theme" ? "Novo tema" : "Nova categoria", "Organização", `
      <form class="form-grid" id="taxonomyForm" data-type="${type}">
        ${field("name", type === "theme" ? "Nome do tema" : "Nome da categoria", "")}
        <button class="primary-btn" type="submit">${hIcon("plus")}Criar</button>
      </form>`);
  }


  // ─── Data Helpers ───
  function parseTags(v) { return String(v || "").split(",").map(t => t.trim()).filter(Boolean); }

  function addTax(item) {
    if (item.theme && !state.themes.includes(item.theme)) state.themes.push(item.theme);
    if (item.category && !state.categories.includes(item.category)) state.categories.push(item.category);
  }

  function splitBulk(text, mode) {
    let parts = mode === "blocks" ? text.split(/\n\s*\n/g) : mode === "semicolon" ? text.split(";") : text.split(/\n/g);
    return parts.map(x => x.replace(/^\s*[-•\d.)]+\s*/, "").trim()).filter(Boolean);
  }

  function quickAdd() {
    const tab = state.ui.libraryTab || "affirmations";
    if (tab === "beliefs") beliefForm();
    else if (tab === "insights") insightForm();
    else if (tab === "themes") taxonomyForm("theme");
    else if (tab === "categories") taxonomyForm("category");
    else affirmationForm();
  }

  async function compressImage(file, maxW = 1400, quality = .8) {
    const url = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const ratio = Math.min(1, maxW / img.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * ratio);
    canvas.height = Math.round(img.height * ratio);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  }

  // ─── TTS Engine ───
  function getPtBrVoices() {
    if (!("speechSynthesis" in window)) return [];
    return voices.filter(v => String(v.lang || "").toLowerCase() === "pt-br");
  }

  function chosenVoice() {
    const ptbr = getPtBrVoices();
    const chosen = ptbr.find(v => v.voiceURI === state.settings.tts.voiceURI);
    return chosen || ptbr[0] || null;
  }

  function refreshVoices() {
    voices = "speechSynthesis" in window ? speechSynthesis.getVoices() : [];
    voices.sort((a, b) => String(a.name).localeCompare(String(b.name), "pt-BR"));
  }

  function speakText(text, title = "Leitura") {
    startQueue([{ text, title, subtitle: "TTS pt-BR" }]);
  }

  function startQueue(items) {
    if (!("speechSynthesis" in window)) return toast("TTS indisponível neste navegador.");
    const clean = items.map(x => ({ ...x, text: String(x.text || "").trim() })).filter(x => x.text);
    if (!clean.length) return toast("Nenhum texto para ler.");
    speechSynthesis.cancel();
    queue = clean;
    queueIndex = 0;
    playerState = { playing: true, paused: false, title: clean[0].title || "Leitura", subtitle: `${clean.length} item(ns)` };
    renderMiniPlayer();
    speakCurrent();
  }

  function speakCurrent() {
    if (!queue[queueIndex]) return stopTTS(true);
    const item = queue[queueIndex];
    const utter = new SpeechSynthesisUtterance(item.text);
    const voice = chosenVoice();
    if (voice) { utter.voice = voice; utter.lang = "pt-BR"; }
    else { utter.lang = "pt-BR"; }
    utter.rate = Number(state.settings.tts.rate || 1);
    utter.pitch = Number(state.settings.tts.pitch || 1);
    utter.volume = Number(state.settings.tts.volume || 1);
    utter.onstart = () => {
      playerState.playing = true;
      playerState.paused = false;
      playerState.title = item.title || "Leitura";
      playerState.subtitle = `${queueIndex + 1} de ${queue.length}`;
      renderMiniPlayer();
    };
    utter.onend = () => { queueIndex += 1; queueIndex < queue.length ? speakCurrent() : stopTTS(true); };
    utter.onerror = () => { queueIndex += 1; queueIndex < queue.length ? speakCurrent() : stopTTS(true); };
    currentUtterance = utter;
    speechSynthesis.speak(utter);
  }

  function pauseTTS() { if ("speechSynthesis" in window) { speechSynthesis.pause(); playerState.paused = true; renderMiniPlayer(); } }
  function resumeTTS() { if ("speechSynthesis" in window) { speechSynthesis.resume(); playerState.paused = false; renderMiniPlayer(); } }

  function stopTTS(done = false) {
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    playerState = { playing: false, paused: false, title: "", subtitle: done ? "Concluído" : "" };
    queue = []; queueIndex = 0; currentUtterance = null;
    renderMiniPlayer();
  }

  function nextTTS() { if (!queue.length) return; speechSynthesis.cancel(); queueIndex = Math.min(queue.length - 1, queueIndex + 1); speakCurrent(); }
  function prevTTS() { if (!queue.length) return; speechSynthesis.cancel(); queueIndex = Math.max(0, queueIndex - 1); speakCurrent(); }

  function renderMiniPlayer() {
    if (!playerState.playing && !queue.length) { miniPlayer.hidden = true; $("#fab").hidden = false; return; }
    const pct = queue.length ? ((queueIndex + 1) / queue.length) * 100 : 0;
    miniPlayer.hidden = false;
    $("#fab").hidden = !miniPlayer.hidden;
    miniPlayer.innerHTML = `
      <div class="player-title">
        <b>${esc(playerState.title || "Leitura")}</b>
        <small>${esc(playerState.subtitle || "")}</small>
        <div class="progress"><span style="width:${pct}%"></span></div>
      </div>
      <div class="player-actions">
        <button class="icon-btn" data-player="prev" aria-label="Anterior">${hIcon("prev")}</button>
        ${playerState.paused
          ? `<button class="icon-btn" data-player="resume" aria-label="Continuar">${hIcon("play")}</button>`
          : `<button class="icon-btn" data-player="pause" aria-label="Pausar">${hIcon("pause")}</button>`}
        <button class="icon-btn" data-player="next" aria-label="Próxima">${hIcon("next")}</button>
        <button class="icon-btn" data-player="stop" aria-label="Parar">${hIcon("stop")}</button>
      </div>`;
  }


  // ─── Practice Sessions ───
  function logPractice(type = "manual") {
    state.practiceLog.unshift({ id: id(), type, date: todayIso(), at: nowIso() });
    save();
    haptic("success");
    toast("Prática registrada!");
    render();
  }

  function startQuickSession() {
    const items = [
      ...state.affirmations.slice(0, 3).map(x => ({ text: x.text, title: x.title || "Afirmação", subtitle: "Prática rápida" })),
      ...state.insights.slice(0, 1).map(x => ({ text: `${x.title || ""}. ${x.text || ""}`, title: x.title || "Insight", subtitle: "Prática rápida" }))
    ];
    if (!items.length) return toast("Adicione conteúdo para iniciar.");
    logPractice("rapida");
    startQueue(items);
  }

  function startDeepSession() {
    const belief = state.beliefs[0];
    const affs = state.affirmations.slice(0, 5);
    const items = [];
    if (belief) items.push({
      title: "Crença em revisão", subtitle: "Sessão profunda",
      text: `Crença atual: ${belief.current || ""}. Nova crença: ${belief.newBelief || ""}. ${belief.script || ""}`
    });
    affs.forEach(x => items.push({ text: x.text, title: x.title || "Afirmação", subtitle: "Sessão profunda" }));
    if (!items.length) return toast("Adicione crenças ou afirmações.");
    logPractice("profunda");
    startQueue(items);
  }

  function startSlideshow() {
    if (!state.board.length) return toast("Adicione imagens ao board.");
    slideshowIndex = 0;
    showSlide();
  }

  function showSlide() {
    const item = state.board[slideshowIndex];
    const src = item.image && item.image.startsWith("idb:") ? "" : item.image;
    const idbKey = item.image && item.image.startsWith("idb:") ? item.id : null;
    openSheet("Slideshow", `${slideshowIndex + 1}/${state.board.length}`, `
      <div class="slideshow">
        <img ${src ? `src="${src}"` : ""} ${idbKey ? `data-idb-src="${idbKey}"` : ""} alt="${esc(item.title || "")}">
        <div>
          <h3>${esc(item.title || "")}</h3>
          <p>${esc(item.description || "")}</p>
        </div>
        <div class="card-actions">
          <button class="ghost-btn" id="slidePrev">${hIcon("prev")}Anterior</button>
          <button class="primary-btn" id="slideNext">${hIcon("next")}Próxima</button>
        </div>
      </div>`);
    loadIdbImages();
    $("#slidePrev").onclick = () => { slideshowIndex = (slideshowIndex - 1 + state.board.length) % state.board.length; showSlide(); };
    $("#slideNext").onclick = () => { slideshowIndex = (slideshowIndex + 1) % state.board.length; showSlide(); };
  }

  // ─── Import / Export ───
  function exportAll() {
    const blob = new Blob([JSON.stringify({ exportedAt: nowIso(), version: APP_VERSION, state }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `painel-mental-backup-${todayIso()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    haptic("success");
    toast("Backup exportado!");
  }

  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const incoming = parsed.state || parsed;
        const mode = confirm("OK = mesclar com dados atuais.\nCancelar = substituir tudo.");
        if (mode) { state = mergeImport(state, incoming); }
        else { state = deepMerge(clone(DEFAULT_STATE), incoming); }
        save(); toast("Importação concluída!"); render();
      } catch { toast("Arquivo JSON inválido."); }
    };
    reader.readAsText(file);
  }

  function mergeImport(current, incoming) {
    const merged = deepMerge(clone(current), incoming);
    for (const key of ["affirmations", "beliefs", "insights", "board", "practiceLog"]) {
      const map = new Map();
      [...(current[key] || []), ...(incoming[key] || [])].forEach(x => map.set(x.id || id(), x));
      merged[key] = [...map.values()];
    }
    merged.themes = unique([...(current.themes || []), ...(incoming.themes || [])]);
    merged.categories = unique([...(current.categories || []), ...(incoming.categories || [])]);
    return merged;
  }


  // ─── Event Binding ───
  function bind() {
    // Navigation
    $("#bottomNav").addEventListener("click", e => {
      const b = e.target.closest("[data-route]");
      if (b) setRoute(b.dataset.route);
    });

    // FAB
    $("#fab").addEventListener("click", () => {
      haptic("medium");
      if (route === "board") imageForm();
      else if (route === "library") quickAdd();
      else if (route === "practice") startQuickSession();
      else affirmationForm();
    });

    // Sheet
    $("#closeSheet").addEventListener("click", () => { haptic("light"); closeSheet(); });
    sheetBackdrop.addEventListener("click", e => { if (e.target === sheetBackdrop) closeSheet(); });

    // Global click delegation
    document.addEventListener("click", e => {
      const routeJump = e.target.closest("[data-route-jump]");
      if (routeJump) return setRoute(routeJump.dataset.routeJump);

      const tab = e.target.closest("[data-library-tab]");
      if (tab) { state.ui.libraryTab = tab.dataset.libraryTab; save(); haptic("light"); renderLibrary(); return; }

      const action = e.target.closest("[data-action]")?.dataset.action;
      if (action) {
        const map = {
          "quick-add": quickAdd,
          "add-affirmation": affirmationForm,
          "bulk-affirmations": bulkAffirmationsForm,
          "add-belief": beliefForm,
          "bulk-beliefs": bulkBeliefsForm,
          "add-insight": insightForm,
          "bulk-insights": bulkInsightsForm,
          "add-image": imageForm,
          "add-theme": () => taxonomyForm("theme"),
          "add-category": () => taxonomyForm("category"),
          "start-quick": startQuickSession,
          "start-deep": startDeepSession,
          "speak-filtered-affirmations": () => startQueue(filterItems(state.affirmations, activeFilters.affirmations).map(x => ({ text: x.text, title: x.title || "Afirmação", subtitle: "Áudio" }))),
          "speak-beliefs": () => startQueue(filterItems(state.beliefs, activeFilters.beliefs).map(x => ({ text: `Crença atual: ${x.current || ""}. Nova: ${x.newBelief || ""}. ${x.script || ""}`, title: x.title || "Crença", subtitle: "Crenças" }))),
          "start-slideshow": startSlideshow,
          "night-session": () => { state.settings.theme = "dark"; state.settings.tts.rate = .8; save(); startDeepSession(); },
          "log-practice": () => logPractice("manual"),
          "speak-today": () => {
            const x = randomOf(state.affirmations) || randomOf(state.beliefs) || randomOf(state.insights);
            if (!x) return toast("Adicione conteúdo para ouvir.");
            speakText(x.text || `${x.current || ""}. ${x.newBelief || ""}`, x.title || "Destaque");
          },
          "test-tts": () => speakText("Esta é uma leitura de teste em português do Brasil.", "Teste"),
          "export-all": exportAll,
          "import-json": () => $("#importFile")?.click(),
          "load-more-affirmations": () => { listLimit.affirmations += 20; renderLibrary(); },
          "load-more-beliefs": () => { listLimit.beliefs += 20; renderLibrary(); },
          "load-more-insights": () => { listLimit.insights += 20; renderLibrary(); },
          "toggle-notify": toggleDailyNotification,
          "wipe": () => {
            if (confirm("Apagar todos os dados? Ação irreversível.")) {
              localStorage.removeItem(KEY);
              state = clone(DEFAULT_STATE);
              stopTTS(); save(); render();
              haptic("heavy");
              toast("Dados apagados.");
            }
          }
        };
        map[action]?.();
      }

      // Player controls
      const player = e.target.closest("[data-player]")?.dataset.player;
      if (player === "pause") pauseTTS();
      if (player === "resume") resumeTTS();
      if (player === "stop") stopTTS();
      if (player === "next") nextTTS();
      if (player === "prev") prevTTS();

      // Speak items
      const speakAff = e.target.closest("[data-speak-affirmation]")?.dataset.speakAffirmation;
      if (speakAff) { const x = state.affirmations.find(i => i.id === speakAff); if (x) speakText(x.text, x.title || "Afirmação"); }

      const speakBelief = e.target.closest("[data-speak-belief]")?.dataset.speakBelief;
      if (speakBelief) { const x = state.beliefs.find(i => i.id === speakBelief); if (x) speakText(`Crença atual: ${x.current || ""}. Nova: ${x.newBelief || ""}. ${x.script || ""}`, x.title || "Crença"); }

      const speakInsight = e.target.closest("[data-speak-insight]")?.dataset.speakInsight;
      if (speakInsight) { const x = state.insights.find(i => i.id === speakInsight); if (x) speakText(`${x.title || ""}. ${x.text || ""}`, x.title || "Insight"); }

      // Favorite toggle
      const fav = e.target.closest("[data-fav]")?.dataset.fav;
      if (fav) {
        const [arr, itemId] = fav.split(":");
        const item = state[arr]?.find(x => x.id === itemId);
        if (item) { item.favorite = !item.favorite; haptic("light"); }
        save(); render();
      }

      // Edit
      const edit = e.target.closest("[data-edit]")?.dataset.edit;
      if (edit) {
        const [type, itemId] = edit.split(":");
        if (type === "affirmation") affirmationForm(state.affirmations.find(x => x.id === itemId));
        if (type === "belief") beliefForm(state.beliefs.find(x => x.id === itemId));
        if (type === "insight") insightForm(state.insights.find(x => x.id === itemId));
        if (type === "image") imageForm(state.board.find(x => x.id === itemId));
      }

      // Delete
      const del = e.target.closest("[data-del]")?.dataset.del;
      if (del) {
        const [arr, itemId] = del.split(":");
        if (confirm("Excluir este item?")) {
          state[arr] = state[arr].filter(x => x.id !== itemId);
          haptic("medium"); save(); render(); toast("Excluído.");
        }
      }

      // View image
      const viewImg = e.target.closest("[data-view-image]")?.dataset.viewImage;
      if (viewImg) { const idx = state.board.findIndex(x => x.id === viewImg); if (idx >= 0) { slideshowIndex = idx; showSlide(); } }

      // Taxonomy
      const taxFilter = e.target.closest("[data-tax-filter]")?.dataset.taxFilter;
      if (taxFilter) { const [type, name] = taxFilter.split(":"); activeFilters.affirmations[type] = name; state.ui.libraryTab = "affirmations"; save(); renderLibrary(); }

      const taxDelete = e.target.closest("[data-tax-delete]")?.dataset.taxDelete;
      if (taxDelete) {
        const [type, name] = taxDelete.split(":");
        if (confirm(`Excluir ${type === "theme" ? "tema" : "categoria"}?`)) {
          if (type === "theme") state.themes = state.themes.filter(x => x !== name);
          if (type === "category") state.categories = state.categories.filter(x => x !== name);
          allItems().forEach(x => { if (x[type] === name) x[type] = ""; });
          save(); render();
        }
      }

      // Color picker
      const color = e.target.closest("[data-color]")?.dataset.color;
      if (color) { state.settings.primary = color; haptic("light"); save(); render(); }
    });

    // Debounced render for search inputs
    const debouncedRender = debounce(() => render(), 150);
    const debouncedLibrary = debounce(() => renderLibrary(), 150);

    // Input events
    document.addEventListener("input", e => {
      const q = e.target.closest("[data-filter-q]");
      if (q) { activeFilters[q.dataset.filterQ].q = q.value; debouncedRender(); }
      if (e.target.id === "globalSearch") { activeFilters.global = e.target.value; debouncedLibrary(); }
      if (e.target.id === "intensityInput") $("#intLabel").textContent = e.target.value;

      const settingIds = {
        appNameField: ["appName"], subtitleField: ["subtitle"], openingField: ["opening"], fontScaleField: ["fontScale"],
        ttsRateField: ["tts", "rate"], ttsPitchField: ["tts", "pitch"], ttsVolumeField: ["tts", "volume"]
      };
      const path = settingIds[e.target.id];
      if (path) {
        if (path.length === 1) state.settings[path[0]] = e.target.type === "range" ? Number(e.target.value) : e.target.value;
        else state.settings[path[0]][path[1]] = Number(e.target.value);
        save();
      }
    });

    // Change events
    document.addEventListener("change", e => {
      const select = e.target.closest("[data-filter-select]");
      if (select) { const [kind, f] = select.dataset.filterSelect.split(":"); activeFilters[kind][f] = select.value; render(); }
      if (e.target.id === "themeField") { state.settings.theme = e.target.value; save(); render(); }
      if (e.target.id === "motionField") { state.settings.motion = e.target.value; save(); render(); }
      if (e.target.id === "ttsVoiceField") { state.settings.tts.voiceURI = e.target.value; save(); }
      if (e.target.id === "importFile" && e.target.files?.[0]) { importJson(e.target.files[0]); e.target.value = ""; }
    });

    // Filter favorite toggle
    document.addEventListener("click", e => {
      const favFilter = e.target.closest("[data-filter-fav]");
      if (favFilter) {
        const kind = favFilter.dataset.filterFav;
        activeFilters[kind].favorite = !activeFilters[kind].favorite;
        haptic("light");
        render();
      }
    });

    // Form submissions
    document.addEventListener("submit", async e => {
      e.preventDefault();
      const fd = new FormData(e.target);

      if (e.target.id === "affirmationForm") {
        const existing = state.affirmations.find(x => x.id === fd.get("id"));
        const item = {
          id: fd.get("id") || id(), title: fd.get("title").trim(), text: fd.get("text").trim(),
          theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")),
          favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso()
        };
        if (!item.text) return toast("Informe o texto.");
        addTax(item);
        state.affirmations = existing ? state.affirmations.map(x => x.id === item.id ? item : x) : [item, ...state.affirmations];
        save(); closeSheet(); haptic("success"); toast("Afirmação salva!"); setRoute("library");
      }

      if (e.target.id === "bulkAffirmationsForm") {
        const chunks = splitBulk(fd.get("bulk"), fd.get("mode"));
        const theme = fd.get("theme").trim(), category = fd.get("category").trim(), tags = parseTags(fd.get("tags"));
        const now = nowIso();
        const items = chunks.map(text => ({ id: id(), title: text.slice(0, 50), text, theme, category, tags, favorite: false, createdAt: now, updatedAt: now }));
        items.forEach(addTax);
        state.affirmations = [...items, ...state.affirmations];
        save(); closeSheet(); haptic("success"); toast(`${items.length} importada(s)!`); renderLibrary();
      }

      if (e.target.id === "beliefForm") {
        const existing = state.beliefs.find(x => x.id === fd.get("id"));
        const item = {
          id: fd.get("id") || id(), title: fd.get("title").trim(), type: fd.get("type"),
          current: fd.get("current").trim(), newBelief: fd.get("newBelief").trim(), trigger: fd.get("trigger").trim(),
          root: fd.get("root").trim(), evidenceOld: fd.get("evidenceOld").trim(), evidenceNew: fd.get("evidenceNew").trim(),
          script: fd.get("script").trim(), intensity: Number(fd.get("intensity") || 5),
          theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")),
          favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso()
        };
        if (!item.current && !item.newBelief) return toast("Informe a crença.");
        addTax(item);
        state.beliefs = existing ? state.beliefs.map(x => x.id === item.id ? item : x) : [item, ...state.beliefs];
        save(); closeSheet(); haptic("success"); toast("Crença salva!"); renderLibrary();
      }

      if (e.target.id === "bulkBeliefsForm") {
        const lines = splitBulk(fd.get("bulk"), "lines");
        const theme = fd.get("theme").trim(), category = fd.get("category").trim(), tags = parseTags(fd.get("tags"));
        const now = nowIso();
        const items = lines.map(line => {
          const [oldB, newB = ""] = line.split("=>").map(x => x.trim());
          return { id: id(), title: oldB.slice(0, 50), type: "transicao", current: oldB, newBelief: newB, trigger: "", root: "", evidenceOld: "", evidenceNew: "", script: newB, intensity: 5, theme, category, tags, favorite: false, createdAt: now, updatedAt: now };
        });
        items.forEach(addTax);
        state.beliefs = [...items, ...state.beliefs];
        save(); closeSheet(); haptic("success"); toast(`${items.length} importada(s)!`); renderLibrary();
      }

      if (e.target.id === "insightForm") {
        const existing = state.insights.find(x => x.id === fd.get("id"));
        const item = {
          id: fd.get("id") || id(), title: fd.get("title").trim(), text: fd.get("text").trim(),
          theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")),
          favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso()
        };
        if (!item.title && !item.text) return toast("Informe o insight.");
        addTax(item);
        state.insights = existing ? state.insights.map(x => x.id === item.id ? item : x) : [item, ...state.insights];
        save(); closeSheet(); haptic("success"); toast("Insight salvo!"); renderLibrary();
      }

      if (e.target.id === "bulkInsightsForm") {
        const chunks = splitBulk(fd.get("bulk"), fd.get("mode"));
        const theme = fd.get("theme").trim(), category = fd.get("category").trim(), tags = parseTags(fd.get("tags"));
        const now = nowIso();
        const items = chunks.map(text => ({ id: id(), title: text.slice(0, 50), text, theme, category, tags, favorite: false, createdAt: now, updatedAt: now }));
        items.forEach(addTax);
        state.insights = [...items, ...state.insights];
        save(); closeSheet(); haptic("success"); toast(`${items.length} importado(s)!`); renderLibrary();
      }

      if (e.target.id === "imageForm") {
        const existing = state.board.find(x => x.id === fd.get("id"));
        const file = fd.get("image");
        let image = existing?.image || "";
        const itemId = fd.get("id") || id();
        if (file && file.size) {
          const base64 = await compressImage(file);
          try {
            await imageDB.put(itemId, base64);
            image = `idb:${itemId}`;
          } catch {
            image = base64;
          }
        }
        if (!image) return toast("Escolha uma imagem.");
        const item = {
          id: itemId, title: fd.get("title").trim(), description: fd.get("description").trim(),
          image, theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")),
          favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso()
        };
        addTax(item);
        state.board = existing ? state.board.map(x => x.id === item.id ? item : x) : [item, ...state.board];
        save(); closeSheet(); haptic("success"); toast("Imagem salva!"); setRoute("board");
      }

      if (e.target.id === "taxonomyForm") {
        const name = fd.get("name").trim();
        const type = e.target.dataset.type;
        if (!name) return toast("Informe o nome.");
        if (type === "theme" && !state.themes.includes(name)) state.themes.push(name);
        if (type === "category" && !state.categories.includes(name)) state.categories.push(name);
        save(); closeSheet(); haptic("success"); toast("Criado!"); renderLibrary();
      }
    });

    // PWA install prompt
    window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); });

    // TTS voices
    if ("speechSynthesis" in window) {
      refreshVoices();
      speechSynthesis.onvoiceschanged = () => { refreshVoices(); if (route === "settings") renderSettings(); };
    }
  }

  // ─── Service Worker ───
  async function registerSW() {
    if ("serviceWorker" in navigator) {
      try { await navigator.serviceWorker.register("./sw.js"); }
      catch (err) { console.warn("SW:", err); }
    }
  }

  // ─── Daily Notification Reminder ───
  let notifyInterval = null;

  function toggleDailyNotification() {
    if (!state.settings.notifyEnabled) {
      if (!("Notification" in window)) return toast("Notificações não suportadas.");
      Notification.requestPermission().then(perm => {
        if (perm === "granted") {
          state.settings.notifyEnabled = true;
          state.settings.notifyTime = "08:00";
          save();
          startNotifyCheck();
          haptic("success");
          toast("Lembrete diário ativado!");
          render();
        } else {
          toast("Permissão de notificação negada.");
        }
      });
    } else {
      state.settings.notifyEnabled = false;
      save();
      stopNotifyCheck();
      haptic("light");
      toast("Lembrete desativado.");
      render();
    }
  }

  function startNotifyCheck() {
    stopNotifyCheck();
    notifyInterval = setInterval(checkNotify, 60000);
    checkNotify();
  }

  function stopNotifyCheck() {
    if (notifyInterval) { clearInterval(notifyInterval); notifyInterval = null; }
  }

  function checkNotify() {
    if (!state.settings.notifyEnabled) return;
    const now = new Date();
    const [h, m] = (state.settings.notifyTime || "08:00").split(":").map(Number);
    const lastNotify = localStorage.getItem("lastNotifyDate");
    const today = todayIso();
    if (lastNotify === today) return;
    if (now.getHours() === h && now.getMinutes() === m) {
      localStorage.setItem("lastNotifyDate", today);
      const aff = dailyOf(state.affirmations);
      new Notification("Painel Mental", {
        body: aff ? aff.text : "Hora de praticar suas afirmações!",
        icon: "./icon-192.svg"
      });
    }
  }

  // ─── Swipe-to-dismiss on Sheet ───
  function setupSheetSwipe() {
    const handle = $(".sheet-handle");
    const sheet = $("#sheet");
    if (!handle || !sheet) return;
    let startY = 0;
    let currentY = 0;
    let isDragging = false;

    handle.addEventListener("touchstart", e => {
      startY = e.touches[0].clientY;
      currentY = startY;
      isDragging = true;
      sheet.classList.add("dragging");
    }, { passive: true });

    document.addEventListener("touchmove", e => {
      if (!isDragging) return;
      currentY = e.touches[0].clientY;
      const diff = currentY - startY;
      if (diff > 0) {
        sheet.style.transform = `translateY(${diff}px)`;
      }
    }, { passive: true });

    document.addEventListener("touchend", () => {
      if (!isDragging) return;
      isDragging = false;
      sheet.classList.remove("dragging");
      const diff = currentY - startY;
      if (diff > 100) {
        closeSheet();
      }
      sheet.style.transform = "";
    });
  }

  // ─── Init ───
  applySettings();
  bind();
  render();
  registerSW();
  setupSheetSwipe();
  if (state.settings.notifyEnabled) startNotifyCheck();
})();
