(() => {
  "use strict";

  const APP_VERSION = "5.1.0-premium";
  const KEY = "painelMentalPwa.v5.premium";
  const LEGACY_KEYS = [
    "painelMentalPwa.v4.designPremium",
    "painelMentalPwa.v3.crencas",
    "painelMentalPwa.v2.premium",
    "painelMentalPwa.v1"
  ];

  const DEFAULT_STATE = {
    settings: {
      appName: "Painel Mental",
      userName: "",
      subtitle: "",
      opening: "",
      theme: "auto",
      primary: "#5e5ce6",
      accent: "#34c759",
      fontScale: 1,
      motion: "on",
      haptics: true,
      onboarded: false,
      reminderTime: "",
      tts: { voiceURI: "", rate: 0.94, pitch: 1, volume: 1 }
    },
    affirmations: [],
    beliefs: [],
    insights: [],
    board: [],
    themes: [],
    categories: [],
    practiceLog: [],
    recent: [],
    ui: { libraryTab: "affirmations" }
  };

  let state = loadState();
  let route = "today";
  let activeFilters = {
    affirmations: { q: "", theme: "", category: "", favorite: false, sort: "recent" },
    beliefs: { q: "", theme: "", category: "", favorite: false, type: "", sort: "recent" },
    insights: { q: "", theme: "", category: "", favorite: false, sort: "recent" },
    board: { q: "", theme: "", category: "", favorite: false, sort: "recent" }
  };

  let voices = [];
  let queue = [];
  let queueIndex = 0;
  let currentUtterance = null;
  let playerState = { playing: false, paused: false, title: "", subtitle: "" };
  let slideshowIndex = 0;
  let inFocusMode = false;

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const main = $("#main");
  const sheet = $("#sheet");
  const sheetBody = $("#sheetBody");
  const sheetTitle = $("#sheetTitle");
  const sheetKicker = $("#sheetKicker");
  const miniPlayer = $("#miniPlayer");
  const toastEl = $("#toast");
  const focusEl = $("#focusMode");

  /* ─── Icon helpers (Phosphor Light by default — premium feel) ─── */
  function icon(name, weight = "light", cls = "") {
    const prefix = weight === "fill" ? "ph-fill" : weight === "regular" ? "ph" : "ph-light";
    return `<i class="${prefix} ph-${name} ${cls}" aria-hidden="true"></i>`;
  }

  /* ─── Haptic feedback (PWA) ─── */
  function haptic(type = "light") {
    if (!state.settings.haptics) return;
    if (!navigator.vibrate) return;
    const map = { light: 8, medium: 14, heavy: 22, success: [10, 30, 10] };
    navigator.vibrate(map[type] || 8);
  }

  function esc(v = "") {
    return String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  }
  function id() { return crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  function todayIso() { return new Date().toISOString().slice(0, 10); }
  function nowIso() { return new Date().toISOString(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function deepMerge(t, s) {
    for (const k of Object.keys(s || {})) {
      if (s[k] && typeof s[k] === "object" && !Array.isArray(s[k])) t[k] = deepMerge(t[k] || {}, s[k]);
      else t[k] = s[k];
    }
    return t;
  }

  function loadState() {
    try {
      let raw = localStorage.getItem(KEY);
      if (!raw) for (const k of LEGACY_KEYS) { raw = localStorage.getItem(k); if (raw) break; }
      const merged = deepMerge(clone(DEFAULT_STATE), raw ? JSON.parse(raw) : {});
      merged.beliefs = merged.beliefs || merged.crencas || [];
      merged.insights = merged.insights || [];
      merged.themes = merged.themes || [];
      merged.categories = merged.categories || [];
      return merged;
    } catch { return clone(DEFAULT_STATE); }
  }

  function save() { localStorage.setItem(KEY, JSON.stringify(state)); applySettings(); }

  function applySettings() {
    document.title = state.settings.appName || "Painel Mental";
    document.documentElement.dataset.theme = state.settings.theme || "auto";
    document.documentElement.dataset.motion = state.settings.motion || "on";
    if (state.settings.primary) document.documentElement.style.setProperty("--primary", state.settings.primary);
    if (state.settings.accent) document.documentElement.style.setProperty("--accent", state.settings.accent);
    document.documentElement.style.setProperty("--fs", state.settings.fontScale || 1);
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove("show"), 2400);
  }

  function setRoute(next) {
    route = next;
    haptic("light");
    $$("#bottomNav button").forEach((b, i) => {
      const active = b.dataset.route === route;
      b.classList.toggle("active", active);
      if (active) {
        const indicator = $(".nav-indicator");
        if (indicator) indicator.style.transform = `translateX(${i * 100}%)`;
      }
    });
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function render() {
    applySettings();
    if (route === "today") renderToday();
    if (route === "practice") renderPractice();
    if (route === "library") renderLibrary();
    if (route === "board") renderBoard();
    if (route === "settings") renderSettings();
    renderMiniPlayer();
    updateNavIndicator();
  }

  function updateNavIndicator() {
    const idx = ["today", "practice", "library", "board", "settings"].indexOf(route);
    const ind = $(".nav-indicator");
    if (ind && idx >= 0) ind.style.transform = `translateX(${idx * 100}%)`;
  }

  function randomOf(arr) { return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; }

  function calcStreak() {
    const days = new Set(state.practiceLog.map(x => x.date));
    let count = 0;
    const d = new Date();
    while (days.has(d.toISOString().slice(0, 10))) {
      count++;
      d.setDate(d.getDate() - 1);
    }
    return count;
  }

  function lastSevenDays() {
    const days = new Set(state.practiceLog.map(x => x.date));
    const out = [];
    const today = todayIso();
    const labels = ["D", "S", "T", "Q", "Q", "S", "S"];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      out.push({ iso, label: labels[d.getDay()], done: days.has(iso), today: iso === today });
    }
    return out;
  }

  function getGreeting() {
    const h = new Date().getHours();
    const n = state.settings.userName ? `, ${esc(state.settings.userName.split(" ")[0])}` : "";
    if (h < 5) return `Boa madrugada${n}`;
    if (h < 12) return `Bom dia${n}`;
    if (h < 18) return `Boa tarde${n}`;
    return `Boa noite${n}`;
  }

  /* ═══════════════════════════════════════
     RENDER: TODAY
     ═══════════════════════════════════════ */
  function renderToday() {
    const aff = randomOf(state.affirmations);
    const belief = randomOf(state.beliefs);
    const insight = randomOf(state.insights);
    const days = lastSevenDays();
    const streak = calcStreak();
    const heroQuote = aff?.text || state.settings.opening || "Pequenos rituais constroem grandes mentes.";

    main.innerHTML = `
      <section class="view">
        <article class="hero-card">
          <p class="hero-greeting">${esc(getGreeting())}</p>
          <h1 class="hero-title">${esc(state.settings.appName)}</h1>
          <p class="hero-quote">${esc(heroQuote)}</p>
          <div class="hero-actions">
            <button class="primary-btn" data-action="start-quick">${icon("play", "fill")} Praticar</button>
            <button class="ghost-btn" data-action="speak-today">${icon("speaker-high")} Ouvir</button>
            ${aff ? `<button class="ghost-btn" data-share-affirmation="${aff.id}">${icon("share-network")} Compartilhar</button>` : ""}
          </div>
        </article>

        <div class="stat-grid">
          <div class="stat"><strong>${state.affirmations.length}</strong><small>Afirmações</small></div>
          <div class="stat"><strong>${state.beliefs.length}</strong><small>Crenças</small></div>
          <div class="stat"><strong>${state.insights.length}</strong><small>Insights</small></div>
          <div class="stat"><strong>${streak}</strong><small>Sequência</small></div>
        </div>

        <section class="section">
          <div class="section-head">
            <h2>Esta semana</h2>
            <span class="kicker" style="margin:0">${days.filter(d => d.done).length}/7</span>
          </div>
          <div class="streak">
            ${days.map(d => `<div class="streak-day ${d.done ? "done" : ""} ${d.today ? "today" : ""}" title="${d.iso}">${d.label}</div>`).join("")}
          </div>
        </section>

        <section class="section">
          <div class="section-head"><h2>Destaques</h2></div>
          <div class="grid two">
            ${aff ? affirmationCard(aff, true) : emptyMini("quotes", "Sem afirmações")}
            ${belief ? beliefCard(belief, true) : emptyMini("lightbulb", "Sem crenças")}
            ${insight ? insightCard(insight, true) : emptyMini("brain", "Sem insights")}
            ${state.board.length ? imageHighlight(randomOf(state.board)) : emptyMini("image", "Sem imagens")}
          </div>
        </section>
      </section>`;
  }

  /* ═══════════════════════════════════════
     RENDER: PRACTICE
     ═══════════════════════════════════════ */
  function renderPractice() {
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Prática")}
        <div class="grid two">
          ${practiceCard("Sessão rápida", "3 afirmações em modo foco", "start-quick", "play-circle")}
          ${practiceCard("Reprogramação", "Crenças + afirmações", "start-deep", "brain")}
          ${practiceCard("Ouvir afirmações", "Áudio em pt-BR", "speak-filtered-affirmations", "headphones")}
          ${practiceCard("Revisar crenças", "Leitura guiada", "speak-beliefs", "lightbulb")}
          ${practiceCard("Visualização", "Slideshow do board", "start-slideshow", "images-square")}
          ${practiceCard("Sessão noturna", "Ritmo lento", "night-session", "moon")}
        </div>
        <section class="section">
          <div class="section-head"><h2>Progresso</h2></div>
          <div class="stat-grid">
            <div class="stat"><strong>${state.practiceLog.length}</strong><small>Total</small></div>
            <div class="stat"><strong>${calcStreak()}</strong><small>Sequência</small></div>
            <div class="stat"><strong>${new Set(state.practiceLog.map(x => x.date)).size}</strong><small>Dias</small></div>
            <div class="stat"><strong>${state.practiceLog.filter(x => x.date === todayIso()).length}</strong><small>Hoje</small></div>
          </div>
        </section>
      </section>`;
  }

  function practiceCard(title, desc, action, ic) {
    return `<article class="card">
      <h3>${icon(ic, "light", "i-lg")} ${esc(title)}</h3>
      <p>${esc(desc)}</p>
      <div class="card-actions"><button class="primary-btn" data-action="${action}">${icon("play", "fill")} Iniciar</button></div>
    </article>`;
  }

  /* ═══════════════════════════════════════
     RENDER: LIBRARY
     ═══════════════════════════════════════ */
  function renderLibrary() {
    const tab = state.ui.libraryTab || "affirmations";
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Biblioteca", `<button class="primary-btn" data-action="quick-add">${icon("plus")} Novo</button>`)}
        <div class="segmented" role="tablist">
          ${seg("affirmations", "Afirmações", tab)}
          ${seg("beliefs", "Crenças", tab)}
          ${seg("insights", "Insights", tab)}
          ${seg("themes", "Temas", tab)}
          ${seg("categories", "Categorias", tab)}
        </div>
        <div id="libraryContent">${renderLibraryContent(tab)}</div>
      </section>`;
  }

  function seg(name, label, tab) {
    return `<button class="chip ${tab === name ? "active" : ""}" data-library-tab="${name}">${esc(label)}</button>`;
  }

  function renderLibraryContent(tab) {
    if (tab === "affirmations") return listAffirmations();
    if (tab === "beliefs") return listBeliefs();
    if (tab === "insights") return listInsights();
    if (tab === "themes") return listThemes();
    if (tab === "categories") return listCategories();
    return "";
  }

  function filterToolbar(kind, extra = "") {
    const f = activeFilters[kind];
    return `<div class="section">
      <div class="search-row">
        <label class="search">
          <i class="ph ph-magnifying-glass"></i>
          <input type="search" data-filter-q="${kind}" value="${esc(f.q)}" placeholder="Buscar" />
        </label>
        ${extra}
      </div>
      <div class="filters" style="margin-top:8px">
        ${selectChip(kind, "theme", "Tema", state.themes, f.theme)}
        ${selectChip(kind, "category", "Categoria", state.categories, f.category)}
        ${selectChip(kind, "sort", "Ordem", ["recent|Recentes", "old|Antigos", "title|Título", "favorite|Favoritos"], f.sort)}
      </div>
    </div>`;
  }

  function selectChip(kind, field, placeholder, values, selected) {
    const opts = [`<option value="">${esc(placeholder)}</option>`].concat(values.map(v => {
      let value = v, label = v;
      if (String(v).includes("|")) [value, label] = String(v).split("|");
      return `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`;
    }));
    return `<select class="chip" data-filter-select="${kind}:${field}">${opts.join("")}</select>`;
  }

  function listAffirmations() {
    const items = filterItems(state.affirmations, activeFilters.affirmations);
    return `
      <div class="section-head" style="margin-top:14px">
        <h2>Afirmações</h2>
        <div class="title-actions">
          <button class="ghost-btn" data-action="bulk-affirmations">${icon("upload-simple")} Massa</button>
          <button class="primary-btn" data-action="add-affirmation">${icon("plus")} Nova</button>
        </div>
      </div>
      ${filterToolbar("affirmations")}
      ${items.length ? `<div class="grid two section">${items.map(x => affirmationCard(x)).join("")}</div>` : emptyState("quotes", "Nenhuma afirmação", "add-affirmation")}`;
  }

  function listBeliefs() {
    const f = activeFilters.beliefs;
    const extra = `<select class="chip" data-filter-select="beliefs:type">
      <option value="">Tipo</option>
      <option value="limitante" ${f.type === "limitante" ? "selected" : ""}>Limitante</option>
      <option value="transicao" ${f.type === "transicao" ? "selected" : ""}>Em transição</option>
      <option value="fortalecedora" ${f.type === "fortalecedora" ? "selected" : ""}>Fortalecedora</option>
    </select>`;
    const items = filterItems(state.beliefs, f);
    return `
      <div class="section-head" style="margin-top:14px">
        <h2>Crenças</h2>
        <div class="title-actions">
          <button class="ghost-btn" data-action="bulk-beliefs">${icon("upload-simple")} Massa</button>
          <button class="primary-btn" data-action="add-belief">${icon("plus")} Nova</button>
        </div>
      </div>
      ${filterToolbar("beliefs", extra)}
      ${items.length ? `<div class="grid two section">${items.map(x => beliefCard(x)).join("")}</div>` : emptyState("lightbulb", "Nenhuma crença", "add-belief")}`;
  }

  function listInsights() {
    const items = filterItems(state.insights, activeFilters.insights);
    return `
      <div class="section-head" style="margin-top:14px">
        <h2>Insights</h2>
        <div class="title-actions">
          <button class="ghost-btn" data-action="bulk-insights">${icon("upload-simple")} Massa</button>
          <button class="primary-btn" data-action="add-insight">${icon("plus")} Novo</button>
        </div>
      </div>
      ${filterToolbar("insights")}
      ${items.length ? `<div class="grid two section">${items.map(x => insightCard(x)).join("")}</div>` : emptyState("brain", "Nenhum insight", "add-insight")}`;
  }

  function listThemes() {
    const themes = unique([...state.themes, ...allItems().map(x => x.theme).filter(Boolean)]);
    return `
      <div class="section-head" style="margin-top:14px">
        <h2>Temas</h2>
        <button class="primary-btn" data-action="add-theme">${icon("plus")} Novo</button>
      </div>
      ${themes.length ? `<div class="grid two section">${themes.map(t => taxonomyCard(t, "theme")).join("")}</div>` : emptyState("tag", "Nenhum tema", "add-theme")}`;
  }

  function listCategories() {
    const cats = unique([...state.categories, ...allItems().map(x => x.category).filter(Boolean)]);
    return `
      <div class="section-head" style="margin-top:14px">
        <h2>Categorias</h2>
        <button class="primary-btn" data-action="add-category">${icon("plus")} Nova</button>
      </div>
      ${cats.length ? `<div class="grid two section">${cats.map(t => taxonomyCard(t, "category")).join("")}</div>` : emptyState("tag", "Nenhuma categoria", "add-category")}`;
  }

  /* ═══════════════════════════════════════
     RENDER: BOARD
     ═══════════════════════════════════════ */
  function renderBoard() {
    const items = filterItems(state.board, activeFilters.board);
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Board", `
          <button class="ghost-btn" data-action="start-slideshow">${icon("play", "fill")} Slideshow</button>
          <button class="primary-btn" data-action="add-image">${icon("plus")} Imagem</button>
        `)}
        ${filterToolbar("board")}
        ${items.length ? `<div class="board-grid section">${items.map(imageCard).join("")}</div>` : emptyState("image", "Board vazio", "add-image")}
      </section>`;
  }

  /* ═══════════════════════════════════════
     RENDER: SETTINGS
     ═══════════════════════════════════════ */
  function renderSettings() {
    const s = state.settings;
    const ptbrVoices = getPtBrVoices();
    main.innerHTML = `
      <section class="view">
        ${screenTitle("Ajustes")}
        <div class="grid">
          <section class="card">
            <h3>Pessoal</h3>
            <div class="form-grid">
              ${field("userName", "Seu primeiro nome", s.userName)}
              ${field("appName", "Nome do app", s.appName)}
              ${textarea("opening", "Frase de abertura (opcional)", s.opening)}
            </div>
          </section>

          <section class="card">
            <h3>Aparência</h3>
            <div class="form-grid">
              <div class="field"><label>Tema</label><select id="themeField">
                ${opt("auto", "Automático", s.theme)}
                ${opt("light", "Claro", s.theme)}
                ${opt("dark", "Escuro", s.theme)}
              </select></div>
              <div class="field"><label>Animações</label><select id="motionField">
                ${opt("on", "Ativadas", s.motion)}
                ${opt("off", "Desativadas", s.motion)}
              </select></div>
              <div class="field"><label>Cor principal</label><div class="color-row">
                ${["#5e5ce6","#5856d6","#007aff","#34c759","#ff9500","#ff3b30","#ff2d55","#af52de","#1a1a1a","#000000"].map(c => `<button class="color-dot ${s.primary === c ? "active" : ""}" style="background:${c}" data-color="${c}" aria-label="Cor ${c}"></button>`).join("")}
              </div></div>
              <div class="field"><label>Tamanho da fonte</label><input id="fontScaleField" type="range" min=".88" max="1.15" step=".01" value="${s.fontScale}"></div>
            </div>
          </section>

          <section class="card">
            <h3>Voz</h3>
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
              <button class="ghost-btn" data-action="test-tts">${icon("speaker-high")} Testar voz</button>
            </div>
          </section>

          <section class="card">
            <h3>Lembrete diário</h3>
            <p>Notificação local no horário escolhido.</p>
            <div class="form-grid" style="margin-top: var(--s-3)">
              <div class="field">
                <label>Horário</label>
                <input id="reminderTimeField" type="time" value="${esc(s.reminderTime || "")}">
              </div>
              ${s.reminderTime ? `<button class="ghost-btn" data-action="clear-reminder">${icon("bell-slash")} Desativar lembrete</button>` : ""}
            </div>
          </section>

          <section class="card">
            <h3>Vibração</h3>
            <p>Feedback tátil em interações (em dispositivos compatíveis).</p>
            <div class="card-actions">
              <button class="${s.haptics ? "primary-btn" : "ghost-btn"}" data-action="toggle-haptics">
                ${icon(s.haptics ? "check" : "x")} ${s.haptics ? "Ativada" : "Desativada"}
              </button>
            </div>
          </section>

          <section class="card">
            <h3>Pacotes iniciais</h3>
            <p>Adicione conjuntos prontos de afirmações e crenças.</p>
            <div class="card-actions">
              ${Object.entries(TEMPLATES).map(([k, t]) => `<button class="ghost-btn" data-template="${k}">${icon(t.icon)} ${esc(t.label)}</button>`).join("")}
            </div>
          </section>

          <section class="card">
            <h3>Dados</h3>
            <p>Tudo permanece local. Sem login. Sem rastreamento.</p>
            <div class="card-actions">
              <button class="primary-btn" data-action="export-all">${icon("download-simple")} Exportar</button>
              <button class="ghost-btn" data-action="import-json">${icon("upload-simple")} Importar</button>
              <input id="importFile" type="file" accept="application/json" hidden>
              <button class="danger-btn" data-action="wipe">${icon("trash")} Apagar tudo</button>
            </div>
          </section>

          <section class="card">
            <p style="font-size:11px; color:var(--muted); text-align:center">v${APP_VERSION}</p>
          </section>
        </div>
      </section>`;
  }

  /* ═══════════════════════════════════════
     UI HELPERS
     ═══════════════════════════════════════ */
  function screenTitle(title, actions = "") {
    return `<header class="screen-title">
      <div><h1>${esc(title)}</h1></div>
      ${actions ? `<div class="title-actions">${actions}</div>` : ""}
    </header>`;
  }

  function emptyMini(ic, title) {
    return `<article class="card"><h3>${icon(ic, "light", "i-lg")} ${esc(title)}</h3></article>`;
  }

  function emptyState(ic, title, action) {
    return `<div class="empty section">
      <div class="empty-icon">${icon(ic, "light", "i-lg")}</div>
      <h3>${esc(title)}</h3>
      ${action ? `<button class="primary-btn" data-action="${action}">${icon("plus")} Criar</button>` : ""}
    </div>`;
  }

  function meta(item) {
    const parts = [];
    if (item.theme) parts.push(`<span class="pill theme">${esc(item.theme)}</span>`);
    if (item.category) parts.push(`<span class="pill">${esc(item.category)}</span>`);
    (item.tags || []).forEach(t => parts.push(`<span class="pill">#${esc(t)}</span>`));
    return parts.length ? `<div class="meta">${parts.join("")}</div>` : "";
  }

  /* ─── Cards ─── */
  function affirmationCard(item, compact = false) {
    return `<article class="card pressable" data-press-context="affirmation:${item.id}">
      <p class="kicker">Afirmação</p>
      <div class="quote-text">${esc(item.text || item.title || "")}</div>
      ${meta(item)}
      <div class="card-actions">
        <button class="ghost-btn" data-speak-affirmation="${item.id}">${icon("speaker-high")}</button>
        ${compact ? "" : `
          <button class="icon-btn" data-fav="affirmations:${item.id}" aria-label="Favorito">${icon(item.favorite ? "star" : "star", item.favorite ? "fill" : "light")}</button>
          <button class="icon-btn" data-share-affirmation="${item.id}" aria-label="Compartilhar">${icon("share-network")}</button>
          <button class="icon-btn" data-edit="affirmation:${item.id}" aria-label="Editar">${icon("pencil-simple")}</button>
        `}
      </div>
    </article>`;
  }

  function beliefCard(item, compact = false) {
    const intensity = Math.max(0, Math.min(10, Number(item.intensity || 0))) * 10;
    return `<article class="card pressable" data-press-context="belief:${item.id}">
      <p class="kicker">${esc(labelBeliefType(item.type))}</p>
      <h3>${esc(item.title || item.current || "Crença")}</h3>
      <div class="belief-pair">
        <div class="belief-line"><b>Atual</b>${esc(item.current || "—")}</div>
        <div class="belief-line"><b>Nova</b>${esc(item.newBelief || "—")}</div>
      </div>
      <div class="intensity"><span style="width:${intensity}%"></span></div>
      ${meta(item)}
      <div class="card-actions">
        <button class="ghost-btn" data-speak-belief="${item.id}">${icon("speaker-high")}</button>
        ${compact ? "" : `
          <button class="icon-btn" data-fav="beliefs:${item.id}" aria-label="Favorito">${icon("star", item.favorite ? "fill" : "light")}</button>
          <button class="icon-btn" data-edit="belief:${item.id}" aria-label="Editar">${icon("pencil-simple")}</button>
        `}
      </div>
    </article>`;
  }

  function insightCard(item, compact = false) {
    return `<article class="card pressable" data-press-context="insight:${item.id}">
      <p class="kicker">Insight</p>
      <h3>${esc(item.title || "Insight")}</h3>
      <p>${esc(item.text || "")}</p>
      ${meta(item)}
      <div class="card-actions">
        <button class="ghost-btn" data-speak-insight="${item.id}">${icon("speaker-high")}</button>
        ${compact ? "" : `
          <button class="icon-btn" data-fav="insights:${item.id}" aria-label="Favorito">${icon("star", item.favorite ? "fill" : "light")}</button>
          <button class="icon-btn" data-edit="insight:${item.id}" aria-label="Editar">${icon("pencil-simple")}</button>
        `}
      </div>
    </article>`;
  }

  function imageCard(item) {
    return `<article class="card board-card">
      <img class="board-img" src="${item.image}" alt="${esc(item.title || "")}" loading="lazy">
      <div class="board-body">
        <h3>${esc(item.title || "Imagem")}</h3>
        ${meta(item)}
        <div class="card-actions">
          <button class="ghost-btn" data-view-image="${item.id}">${icon("arrows-out")}</button>
          <button class="icon-btn" data-fav="board:${item.id}" aria-label="Favorito">${icon("star", item.favorite ? "fill" : "light")}</button>
          <button class="icon-btn" data-edit="image:${item.id}" aria-label="Editar">${icon("pencil-simple")}</button>
          <button class="icon-btn" data-del="board:${item.id}" aria-label="Excluir" style="color:var(--bad)">${icon("trash")}</button>
        </div>
      </div>
    </article>`;
  }

  function imageHighlight(item) {
    return `<article class="card board-card">
      <img class="board-img" src="${item.image}" alt="${esc(item.title || "")}" loading="lazy">
      <div class="board-body"><h3>${esc(item.title || "")}</h3></div>
    </article>`;
  }

  function taxonomyCard(name, type) {
    const counts = {
      aff: state.affirmations.filter(x => x[type] === name).length,
      bel: state.beliefs.filter(x => x[type] === name).length,
      ins: state.insights.filter(x => x[type] === name).length
    };
    return `<article class="card">
      <p class="kicker">${type === "theme" ? "Tema" : "Categoria"}</p>
      <h3>${esc(name)}</h3>
      <p>${counts.aff + counts.bel + counts.ins} itens</p>
      <div class="card-actions">
        <button class="ghost-btn" data-tax-filter="${type}:${esc(name)}">${icon("magnifying-glass")} Filtrar</button>
        <button class="icon-btn" data-tax-delete="${type}:${esc(name)}" aria-label="Excluir" style="color:var(--bad)">${icon("trash")}</button>
      </div>
    </article>`;
  }

  function labelBeliefType(t) {
    return ({ limitante: "Limitante", transicao: "Em transição", fortalecedora: "Fortalecedora" })[t] || "Em revisão";
  }

  /* ─── Data helpers ─── */
  function allItems() { return [...state.affirmations, ...state.beliefs, ...state.insights, ...state.board]; }
  function unique(values) { return [...new Set(values.map(x => String(x || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")); }
  function filterItems(items, f = {}) {
    let out = [...items];
    const q = String(f.q || "").toLowerCase().trim();
    if (q) out = out.filter(x => [x.title, x.text, x.current, x.newBelief, x.trigger, x.root, x.script, x.description, x.theme, x.category, (x.tags || []).join(" ")].join(" ").toLowerCase().includes(q));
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

  /* ═══════════════════════════════════════
     SHEET (native dialog)
     ═══════════════════════════════════════ */
  function openSheet(title, kicker, html) {
    sheetTitle.textContent = title;
    sheetKicker.textContent = kicker;
    sheetBody.innerHTML = html;
    if (typeof sheet.showModal === "function") sheet.showModal();
    else sheet.setAttribute("open", "");
    setTimeout(() => sheetBody.querySelector("input, textarea, select, button")?.focus(), 80);
  }

  function closeSheet() {
    if (typeof sheet.close === "function") sheet.close();
    else sheet.removeAttribute("open");
    sheetBody.innerHTML = "";
  }

  function opt(value, label, selected) { return `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`; }
  function field(name, label, value = "", type = "text") { return `<div class="field"><label>${esc(label)}</label><input name="${name}" id="${name}Field" type="${type}" value="${esc(value)}"></div>`; }
  function textarea(name, label, value = "") { return `<div class="field"><label>${esc(label)}</label><textarea name="${name}" id="${name}Field">${esc(value)}</textarea></div>`; }
  function taxFields(item = {}) {
    return `<div class="form-row">${field("theme", "Tema", item.theme || "")}${field("category", "Categoria", item.category || "")}</div>${field("tags", "Tags (vírgula)", (item.tags || []).join(", "))}`;
  }

  function affirmationForm(item = null) {
    openSheet(item ? "Editar afirmação" : "Nova afirmação", "Afirmação", `
      <form class="form-grid" id="affirmationForm">
        <input type="hidden" name="id" value="${esc(item?.id || "")}">
        ${field("title", "Título", item?.title || "")}
        ${textarea("text", "Texto", item?.text || "")}
        ${taxFields(item || {})}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${icon("check")} Salvar</button>
      </form>`);
  }

  function bulkAffirmationsForm() {
    openSheet("Inclusão em massa", "Afirmações", `
      <form class="form-grid" id="bulkAffirmationsForm">
        <div class="field"><label>Uma afirmação por linha</label><textarea name="bulk" style="min-height:200px" placeholder="Eu ajo com calma e firmeza.&#10;Minha mente trabalha a meu favor."></textarea></div>
        <div class="form-row">${field("theme", "Tema", "")}${field("category", "Categoria", "")}</div>
        ${field("tags", "Tags", "")}
        <div class="field"><label>Separação</label><select name="mode">
          <option value="lines">Uma por linha</option>
          <option value="blocks">Blocos (linha em branco)</option>
          <option value="semicolon">Ponto e vírgula</option>
        </select></div>
        <button class="primary-btn" type="submit">${icon("check")} Importar</button>
      </form>`);
  }

  function beliefForm(item = null) {
    openSheet(item ? "Editar crença" : "Nova crença", "Crença", `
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
        ${textarea("trigger", "Gatilho", item?.trigger || "")}
        ${textarea("root", "Raiz", item?.root || "")}
        ${textarea("evidenceOld", "Evidências contra", item?.evidenceOld || "")}
        ${textarea("evidenceNew", "Evidências a favor", item?.evidenceNew || "")}
        ${textarea("script", "Script de instalação", item?.script || "")}
        <div class="field"><label>Intensidade: <span id="intLabel">${item?.intensity || 5}</span>/10</label><input name="intensity" id="intensityInput" type="range" min="0" max="10" step="1" value="${item?.intensity || 5}"></div>
        ${taxFields(item || {})}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${icon("check")} Salvar</button>
      </form>`);
  }

  function bulkBeliefsForm() {
    openSheet("Crenças em massa", "Importação", `
      <form class="form-grid" id="bulkBeliefsForm">
        <div class="field"><label>Formato: antiga => nova</label><textarea name="bulk" style="min-height:200px" placeholder="Eu sempre procrastino => Eu começo pequeno"></textarea></div>
        <div class="form-row">${field("theme", "Tema", "")}${field("category", "Categoria", "")}</div>
        ${field("tags", "Tags", "")}
        <button class="primary-btn" type="submit">${icon("check")} Importar</button>
      </form>`);
  }

  function insightForm(item = null) {
    openSheet(item ? "Editar insight" : "Novo insight", "Insight", `
      <form class="form-grid" id="insightForm">
        <input type="hidden" name="id" value="${esc(item?.id || "")}">
        ${field("title", "Título", item?.title || "")}
        ${textarea("text", "Texto", item?.text || "")}
        ${taxFields(item || {})}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${icon("check")} Salvar</button>
      </form>`);
  }

  function bulkInsightsForm() {
    openSheet("Insights em massa", "Importação", `
      <form class="form-grid" id="bulkInsightsForm">
        <div class="field"><label>Um por linha ou bloco</label><textarea name="bulk" style="min-height:200px" placeholder="Disciplina começa quando a ação é pequena."></textarea></div>
        <div class="form-row">${field("theme", "Tema", "")}${field("category", "Categoria", "")}</div>
        ${field("tags", "Tags", "")}
        <div class="field"><label>Separação</label><select name="mode"><option value="blocks">Blocos</option><option value="lines">Linhas</option></select></div>
        <button class="primary-btn" type="submit">${icon("check")} Importar</button>
      </form>`);
  }

  function imageForm(item = null) {
    openSheet(item ? "Editar imagem" : "Nova imagem", "Board", `
      <form class="form-grid" id="imageForm">
        <input type="hidden" name="id" value="${esc(item?.id || "")}">
        ${field("title", "Título", item?.title || "")}
        ${textarea("description", "Descrição", item?.description || "")}
        ${taxFields(item || {})}
        <div class="field"><label>Imagem</label><input name="image" type="file" accept="image/*" ${item ? "" : "required"}></div>
        ${item?.image ? `<img class="board-img" src="${item.image}" alt="">` : ""}
        <label class="chip"><input type="checkbox" name="favorite" ${item?.favorite ? "checked" : ""}> Favorito</label>
        <button class="primary-btn" type="submit">${icon("check")} Salvar</button>
      </form>`);
  }

  function taxonomyForm(type) {
    openSheet(type === "theme" ? "Novo tema" : "Nova categoria", "Organização", `
      <form class="form-grid" id="taxonomyForm" data-type="${type}">
        ${field("name", type === "theme" ? "Nome do tema" : "Nome da categoria", "")}
        <button class="primary-btn" type="submit">${icon("check")} Criar</button>
      </form>`);
  }

  /* ─── Bulk + image helpers ─── */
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
  async function compressImage(file, maxW = 1600, quality = .82) {
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const ratio = Math.min(1, maxW / img.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * ratio);
    canvas.height = Math.round(img.height * ratio);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  }

  /* ═══════════════════════════════════════
     TTS ENGINE
     ═══════════════════════════════════════ */
  function getPtBrVoices() {
    if (!("speechSynthesis" in window)) return [];
    return voices.filter(v => String(v.lang || "").toLowerCase() === "pt-br");
  }
  function chosenVoice() {
    const ptbr = getPtBrVoices();
    return ptbr.find(v => v.voiceURI === state.settings.tts.voiceURI) || ptbr[0] || null;
  }
  function refreshVoices() {
    voices = "speechSynthesis" in window ? speechSynthesis.getVoices() : [];
    voices.sort((a, b) => String(a.name).localeCompare(String(b.name), "pt-BR"));
  }
  function speakText(text, title = "Leitura") { startQueue([{ text, title, subtitle: "TTS" }]); }
  function startQueue(items) {
    if (!("speechSynthesis" in window)) return toast("TTS indisponível.");
    const clean = items.map(x => ({ ...x, text: String(x.text || "").trim() })).filter(x => x.text);
    if (!clean.length) return toast("Nada para ler.");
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
    if (voice) { utter.voice = voice; }
    utter.lang = "pt-BR";
    utter.rate = Number(state.settings.tts.rate || 1);
    utter.pitch = Number(state.settings.tts.pitch || 1);
    utter.volume = Number(state.settings.tts.volume || 1);
    utter.onstart = () => {
      playerState = { playing: true, paused: false, title: item.title || "Leitura", subtitle: `${queueIndex + 1}/${queue.length}` };
      renderMiniPlayer();
      if (inFocusMode) updateFocusContent(item, queueIndex, queue.length);
    };
    utter.onend = () => { queueIndex++; queueIndex < queue.length ? speakCurrent() : stopTTS(true); };
    utter.onerror = () => { queueIndex++; queueIndex < queue.length ? speakCurrent() : stopTTS(true); };
    currentUtterance = utter;
    speechSynthesis.speak(utter);
  }
  function pauseTTS() { if ("speechSynthesis" in window) { speechSynthesis.pause(); playerState.paused = true; renderMiniPlayer(); updateFocusPlayBtn(); } }
  function resumeTTS() { if ("speechSynthesis" in window) { speechSynthesis.resume(); playerState.paused = false; renderMiniPlayer(); updateFocusPlayBtn(); } }
  function stopTTS(done = false) {
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    playerState = { playing: false, paused: false, title: "", subtitle: "" };
    queue = []; queueIndex = 0; currentUtterance = null;
    renderMiniPlayer();
    if (inFocusMode && done) closeFocus();
  }
  function nextTTS() { if (!queue.length) return; speechSynthesis.cancel(); queueIndex = Math.min(queue.length - 1, queueIndex + 1); speakCurrent(); }
  function prevTTS() { if (!queue.length) return; speechSynthesis.cancel(); queueIndex = Math.max(0, queueIndex - 1); speakCurrent(); }

  function renderMiniPlayer() {
    if (inFocusMode) { miniPlayer.hidden = true; return; }
    if (!playerState.playing && !queue.length) { miniPlayer.hidden = true; return; }
    const pct = queue.length ? ((queueIndex + 1) / queue.length) * 100 : 0;
    miniPlayer.hidden = false;
    miniPlayer.innerHTML = `
      <div class="player-title">
        <b>${esc(playerState.title)}</b>
        <small>${esc(playerState.subtitle)}</small>
        <div class="progress"><span style="width:${pct}%"></span></div>
      </div>
      <div class="player-actions">
        <button class="icon-btn" data-player="prev" aria-label="Anterior">${icon("skip-back")}</button>
        ${playerState.paused
          ? `<button class="icon-btn" data-player="resume" aria-label="Continuar">${icon("play", "fill")}</button>`
          : `<button class="icon-btn" data-player="pause" aria-label="Pausar">${icon("pause", "fill")}</button>`}
        <button class="icon-btn" data-player="next" aria-label="Próxima">${icon("skip-forward")}</button>
        <button class="icon-btn" data-player="stop" aria-label="Parar">${icon("x")}</button>
      </div>`;
  }

  /* ═══════════════════════════════════════
     FOCUS MODE — cinematic immersive
     ═══════════════════════════════════════ */
  function openFocus(items, kicker = "Prática") {
    if (!items.length) return;
    inFocusMode = true;
    focusEl.hidden = false;
    focusEl.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    $("#focusKicker").textContent = kicker;
    updateFocusContent(items[0], 0, items.length);
    haptic("medium");
    startQueue(items);
  }
  function updateFocusContent(item, idx, total) {
    if (!inFocusMode) return;
    const el = $("#focusText");
    el.style.animation = "none";
    void el.offsetWidth;
    el.style.animation = "";
    el.textContent = item.text;
    $("#focusStep").textContent = `${idx + 1} / ${total}`;
    updateFocusPlayBtn();
  }
  function updateFocusPlayBtn() {
    const btn = $("#focusPlay");
    if (!btn) return;
    btn.innerHTML = playerState.paused ? icon("play", "fill") : icon("pause", "fill");
  }
  function closeFocus() {
    inFocusMode = false;
    focusEl.hidden = true;
    focusEl.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    stopTTS();
  }

  /* ═══════════════════════════════════════
     PRACTICE SESSIONS
     ═══════════════════════════════════════ */
  function logPractice(type = "manual") {
    state.practiceLog.unshift({ id: id(), type, date: todayIso(), at: nowIso() });
    save();
    haptic("success");
    toast("Prática registrada");
    render();
  }

  function startQuickSession() {
    const items = [
      ...state.affirmations.slice(0, 3).map(x => ({ text: x.text, title: x.title || "Afirmação", subtitle: "Prática rápida" })),
      ...state.insights.slice(0, 1).map(x => ({ text: `${x.title || ""}. ${x.text || ""}`, title: x.title || "Insight", subtitle: "Prática rápida" }))
    ];
    if (!items.length) return toast("Adicione conteúdo primeiro.");
    logPractice("rapida");
    openFocus(items, "Sessão rápida");
  }

  function startDeepSession() {
    const belief = state.beliefs[0];
    const affs = state.affirmations.slice(0, 5);
    const items = [];
    if (belief) items.push({ title: "Crença", subtitle: "Reprogramação", text: `Crença atual: ${belief.current || ""}. Nova crença: ${belief.newBelief || ""}. ${belief.script || ""}` });
    affs.forEach(x => items.push({ text: x.text, title: x.title || "Afirmação", subtitle: "Reprogramação" }));
    if (!items.length) return toast("Adicione conteúdo primeiro.");
    logPractice("profunda");
    openFocus(items, "Reprogramação");
  }

  function startSlideshow() {
    if (!state.board.length) return toast("Board vazio.");
    slideshowIndex = 0;
    showSlide();
  }
  function showSlide() {
    const item = state.board[slideshowIndex];
    openSheet("Slideshow", `${slideshowIndex + 1}/${state.board.length}`, `
      <div class="slideshow">
        <img src="${item.image}" alt="${esc(item.title || "")}">
        <h3>${esc(item.title || "")}</h3>
        <div class="card-actions">
          <button class="ghost-btn" id="slidePrev">${icon("caret-left")} Anterior</button>
          <button class="primary-btn" id="slideNext">Próxima ${icon("caret-right")}</button>
        </div>
      </div>`);
    $("#slidePrev").onclick = () => { slideshowIndex = (slideshowIndex - 1 + state.board.length) % state.board.length; showSlide(); };
    $("#slideNext").onclick = () => { slideshowIndex = (slideshowIndex + 1) % state.board.length; showSlide(); };
  }

  /* ─── Import / export ─── */
  function exportAll() {
    const blob = new Blob([JSON.stringify({ exportedAt: nowIso(), version: APP_VERSION, state }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `painel-mental-backup-${todayIso()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const incoming = parsed.state || parsed;
        const mergeMode = confirm("OK = mesclar com dados atuais. Cancelar = substituir tudo.");
        if (mergeMode) state = mergeImport(state, incoming);
        else state = deepMerge(clone(DEFAULT_STATE), incoming);
        save(); toast("Importação concluída"); render();
      } catch { toast("JSON inválido"); }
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

  /* ═══════════════════════════════════════
     EVENT BINDING
     ═══════════════════════════════════════ */
  function bind() {
    $("#bottomNav").addEventListener("click", e => {
      const b = e.target.closest("[data-route]");
      if (b) setRoute(b.dataset.route);
    });

    /* Onboarding */
    $("#onbNext")?.addEventListener("click", advanceOnboarding);
    $("#onbSkip")?.addEventListener("click", () => { haptic("light"); finishOnboarding(); });

    $("#fab").addEventListener("click", () => {
      haptic("light");
      if (route === "board") imageForm();
      else if (route === "library") quickAdd();
      else if (route === "practice") startQuickSession();
      else affirmationForm();
    });

    $("#closeSheet").addEventListener("click", () => { haptic("light"); closeSheet(); });
    sheet.addEventListener("click", e => { if (e.target === sheet) closeSheet(); });
    sheet.addEventListener("close", () => { sheetBody.innerHTML = ""; });

    /* Context menu */
    ctxMenu.addEventListener("click", e => { if (e.target === ctxMenu) ctxMenu.close(); });

    /* Focus mode */
    $("#focusClose").addEventListener("click", () => { haptic("light"); closeFocus(); });
    $("#focusPrev").addEventListener("click", () => { haptic("light"); prevTTS(); });
    $("#focusNext").addEventListener("click", () => { haptic("light"); nextTTS(); });
    $("#focusPlay").addEventListener("click", () => {
      haptic("light");
      if (playerState.paused) resumeTTS();
      else pauseTTS();
    });

    /* Keyboard */
    document.addEventListener("keydown", e => {
      if (inFocusMode && e.key === "Escape") closeFocus();
      if (inFocusMode && e.key === " ") { e.preventDefault(); playerState.paused ? resumeTTS() : pauseTTS(); }
      if (inFocusMode && e.key === "ArrowRight") nextTTS();
      if (inFocusMode && e.key === "ArrowLeft") prevTTS();
    });

    document.addEventListener("click", e => {
      const tab = e.target.closest("[data-library-tab]");
      if (tab) { haptic("light"); state.ui.libraryTab = tab.dataset.libraryTab; save(); renderLibrary(); return; }

      const action = e.target.closest("[data-action]")?.dataset.action;
      if (action) {
        haptic("light");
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
          "speak-filtered-affirmations": () => startQueue(filterItems(state.affirmations, activeFilters.affirmations).map(x => ({ text: x.text, title: x.title || "Afirmação", subtitle: "Afirmações" }))),
          "speak-beliefs": () => startQueue(filterItems(state.beliefs, activeFilters.beliefs).map(x => ({ text: `${x.current || ""}. ${x.newBelief || ""}. ${x.script || ""}`, title: x.title || "Crença", subtitle: "Crenças" }))),
          "start-slideshow": startSlideshow,
          "night-session": () => { state.settings.tts.rate = .78; save(); startDeepSession(); },
          "speak-today": () => {
            const x = randomOf(state.affirmations) || randomOf(state.beliefs) || randomOf(state.insights);
            if (!x) return toast("Adicione conteúdo");
            speakText(x.text || `${x.current || ""}. ${x.newBelief || ""}`, x.title || "Destaque");
          },
          "test-tts": () => speakText("Esta é uma leitura de teste em português do Brasil.", "Teste"),
          "toggle-haptics": () => { state.settings.haptics = !state.settings.haptics; save(); render(); haptic("medium"); },
          "clear-reminder": () => { state.settings.reminderTime = ""; save(); if (reminderTimer) clearTimeout(reminderTimer); render(); toast("Lembrete desativado"); },
          "export-all": exportAll,
          "import-json": () => $("#importFile")?.click(),
          "wipe": () => {
            if (confirm("Apagar todos os dados?")) {
              localStorage.removeItem(KEY); state = clone(DEFAULT_STATE); stopTTS(); save(); render(); toast("Dados apagados");
            }
          }
        };
        map[action]?.();
      }

      const player = e.target.closest("[data-player]")?.dataset.player;
      if (player === "pause") pauseTTS();
      if (player === "resume") resumeTTS();
      if (player === "stop") stopTTS();
      if (player === "next") nextTTS();
      if (player === "prev") prevTTS();

      const speakAff = e.target.closest("[data-speak-affirmation]")?.dataset.speakAffirmation;
      if (speakAff) { const x = state.affirmations.find(i => i.id === speakAff); if (x) speakText(x.text, x.title || "Afirmação"); }
      const shareAff = e.target.closest("[data-share-affirmation]")?.dataset.shareAffirmation;
      if (shareAff) { const x = state.affirmations.find(i => i.id === shareAff); if (x) shareAffirmation(x); }
      const speakBel = e.target.closest("[data-speak-belief]")?.dataset.speakBelief;
      if (speakBel) { const x = state.beliefs.find(i => i.id === speakBel); if (x) speakText(`${x.current || ""}. ${x.newBelief || ""}. ${x.script || ""}`, x.title || "Crença"); }
      const speakIns = e.target.closest("[data-speak-insight]")?.dataset.speakInsight;
      if (speakIns) { const x = state.insights.find(i => i.id === speakIns); if (x) speakText(`${x.title || ""}. ${x.text || ""}`, x.title || "Insight"); }

      const fav = e.target.closest("[data-fav]")?.dataset.fav;
      if (fav) { haptic("light"); const [arr, itemId] = fav.split(":"); const item = state[arr]?.find(x => x.id === itemId); if (item) item.favorite = !item.favorite; save(); render(); }

      const edit = e.target.closest("[data-edit]")?.dataset.edit;
      if (edit) {
        haptic("light");
        const [type, itemId] = edit.split(":");
        if (type === "affirmation") affirmationForm(state.affirmations.find(x => x.id === itemId));
        if (type === "belief") beliefForm(state.beliefs.find(x => x.id === itemId));
        if (type === "insight") insightForm(state.insights.find(x => x.id === itemId));
        if (type === "image") imageForm(state.board.find(x => x.id === itemId));
      }

      const del = e.target.closest("[data-del]")?.dataset.del;
      if (del) { const [arr, itemId] = del.split(":"); if (confirm("Excluir?")) { state[arr] = state[arr].filter(x => x.id !== itemId); save(); render(); toast("Excluído"); haptic("medium"); } }

      const viewImg = e.target.closest("[data-view-image]")?.dataset.viewImage;
      if (viewImg) { const idx = state.board.findIndex(x => x.id === viewImg); if (idx >= 0) { slideshowIndex = idx; showSlide(); } }

      const taxFilter = e.target.closest("[data-tax-filter]")?.dataset.taxFilter;
      if (taxFilter) { const [type, name] = taxFilter.split(":"); activeFilters.affirmations[type] = name; state.ui.libraryTab = "affirmations"; save(); renderLibrary(); }

      const taxDelete = e.target.closest("[data-tax-delete]")?.dataset.taxDelete;
      if (taxDelete) {
        const [type, name] = taxDelete.split(":");
        if (confirm("Excluir?")) {
          if (type === "theme") state.themes = state.themes.filter(x => x !== name);
          if (type === "category") state.categories = state.categories.filter(x => x !== name);
          allItems().forEach(x => { if (x[type] === name) x[type] = ""; });
          save(); render();
        }
      }

      const color = e.target.closest("[data-color]")?.dataset.color;
      if (color) { haptic("light"); state.settings.primary = color; save(); render(); }

      const tplKey = e.target.closest("[data-template]")?.dataset.template;
      if (tplKey) {
        if (confirm(`Adicionar pacote "${TEMPLATES[tplKey]?.label}"?`)) {
          applyTemplates([tplKey]);
          save(); haptic("success"); toast("Pacote adicionado"); render();
        }
      }
    });

    document.addEventListener("input", e => {
      const q = e.target.closest("[data-filter-q]");
      if (q) { activeFilters[q.dataset.filterQ].q = q.value; renderLibrary(); }
      if (e.target.id === "intensityInput") $("#intLabel").textContent = e.target.value;

      const map = {
        userNameField: ["userName"],
        appNameField: ["appName"],
        subtitleField: ["subtitle"],
        openingField: ["opening"],
        fontScaleField: ["fontScale"],
        ttsRateField: ["tts", "rate"],
        ttsPitchField: ["tts", "pitch"],
        ttsVolumeField: ["tts", "volume"]
      };
      const path = map[e.target.id];
      if (path) {
        if (path.length === 1) state.settings[path[0]] = e.target.type === "range" ? Number(e.target.value) : e.target.value;
        else state.settings[path[0]][path[1]] = Number(e.target.value);
        save();
      }
    });

    document.addEventListener("change", e => {
      const select = e.target.closest("[data-filter-select]");
      if (select) { const [kind, f] = select.dataset.filterSelect.split(":"); activeFilters[kind][f] = select.value; renderLibrary(); }
      if (e.target.id === "themeField") { state.settings.theme = e.target.value; save(); render(); }
      if (e.target.id === "motionField") { state.settings.motion = e.target.value; save(); render(); }
      if (e.target.id === "ttsVoiceField") { state.settings.tts.voiceURI = e.target.value; save(); }
      if (e.target.id === "reminderTimeField") {
        const t = e.target.value;
        if (t) requestReminderPermission(t);
        else { state.settings.reminderTime = ""; save(); if (reminderTimer) clearTimeout(reminderTimer); }
      }
      if (e.target.id === "importFile" && e.target.files?.[0]) { importJson(e.target.files[0]); e.target.value = ""; }
    });

    document.addEventListener("submit", async e => {
      e.preventDefault();
      const fd = new FormData(e.target);

      if (e.target.id === "affirmationForm") {
        const existing = state.affirmations.find(x => x.id === fd.get("id"));
        const item = { id: fd.get("id") || id(), title: fd.get("title").trim(), text: fd.get("text").trim(), theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")), favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso() };
        if (!item.text) return toast("Informe o texto");
        addTax(item);
        state.affirmations = existing ? state.affirmations.map(x => x.id === item.id ? item : x) : [item, ...state.affirmations];
        save(); closeSheet(); haptic("success"); toast("Salvo"); setRoute("library");
      }

      if (e.target.id === "bulkAffirmationsForm") {
        const chunks = splitBulk(fd.get("bulk"), fd.get("mode"));
        const theme = fd.get("theme").trim(), category = fd.get("category").trim(), tags = parseTags(fd.get("tags"));
        const now = nowIso();
        const items = chunks.map(text => ({ id: id(), title: text.slice(0, 54), text, theme, category, tags, favorite: false, createdAt: now, updatedAt: now }));
        items.forEach(addTax);
        state.affirmations = [...items, ...state.affirmations];
        save(); closeSheet(); haptic("success"); toast(`${items.length} importada(s)`); renderLibrary();
      }

      if (e.target.id === "beliefForm") {
        const existing = state.beliefs.find(x => x.id === fd.get("id"));
        const item = { id: fd.get("id") || id(), title: fd.get("title").trim(), type: fd.get("type"), current: fd.get("current").trim(), newBelief: fd.get("newBelief").trim(), trigger: fd.get("trigger").trim(), root: fd.get("root").trim(), evidenceOld: fd.get("evidenceOld").trim(), evidenceNew: fd.get("evidenceNew").trim(), script: fd.get("script").trim(), intensity: Number(fd.get("intensity") || 5), theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")), favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso() };
        if (!item.current && !item.newBelief) return toast("Informe a crença");
        addTax(item);
        state.beliefs = existing ? state.beliefs.map(x => x.id === item.id ? item : x) : [item, ...state.beliefs];
        save(); closeSheet(); haptic("success"); toast("Salvo"); renderLibrary();
      }

      if (e.target.id === "bulkBeliefsForm") {
        const lines = splitBulk(fd.get("bulk"), "lines");
        const theme = fd.get("theme").trim(), category = fd.get("category").trim(), tags = parseTags(fd.get("tags"));
        const now = nowIso();
        const items = lines.map(line => { const [oldB, newB = ""] = line.split("=>").map(x => x.trim()); return { id: id(), title: oldB.slice(0, 54), type: "transicao", current: oldB, newBelief: newB, trigger: "", root: "", evidenceOld: "", evidenceNew: "", script: newB, intensity: 5, theme, category, tags, favorite: false, createdAt: now, updatedAt: now }; });
        items.forEach(addTax);
        state.beliefs = [...items, ...state.beliefs];
        save(); closeSheet(); haptic("success"); toast(`${items.length} importada(s)`); renderLibrary();
      }

      if (e.target.id === "insightForm") {
        const existing = state.insights.find(x => x.id === fd.get("id"));
        const item = { id: fd.get("id") || id(), title: fd.get("title").trim(), text: fd.get("text").trim(), theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")), favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso() };
        if (!item.title && !item.text) return toast("Informe o insight");
        addTax(item);
        state.insights = existing ? state.insights.map(x => x.id === item.id ? item : x) : [item, ...state.insights];
        save(); closeSheet(); haptic("success"); toast("Salvo"); renderLibrary();
      }

      if (e.target.id === "bulkInsightsForm") {
        const chunks = splitBulk(fd.get("bulk"), fd.get("mode"));
        const theme = fd.get("theme").trim(), category = fd.get("category").trim(), tags = parseTags(fd.get("tags"));
        const now = nowIso();
        const items = chunks.map(text => ({ id: id(), title: text.slice(0, 54), text, theme, category, tags, favorite: false, createdAt: now, updatedAt: now }));
        items.forEach(addTax);
        state.insights = [...items, ...state.insights];
        save(); closeSheet(); haptic("success"); toast(`${items.length} importado(s)`); renderLibrary();
      }

      if (e.target.id === "imageForm") {
        const existing = state.board.find(x => x.id === fd.get("id"));
        const file = fd.get("image");
        let image = existing?.image || "";
        if (file && file.size) image = await compressImage(file);
        if (!image) return toast("Escolha uma imagem");
        const item = { id: fd.get("id") || id(), title: fd.get("title").trim(), description: fd.get("description").trim(), image, theme: fd.get("theme").trim(), category: fd.get("category").trim(), tags: parseTags(fd.get("tags")), favorite: fd.get("favorite") === "on", createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso() };
        addTax(item);
        state.board = existing ? state.board.map(x => x.id === item.id ? item : x) : [item, ...state.board];
        save(); closeSheet(); haptic("success"); toast("Salvo"); setRoute("board");
      }

      if (e.target.id === "taxonomyForm") {
        const name = fd.get("name").trim();
        const type = e.target.dataset.type;
        if (!name) return toast("Informe o nome");
        if (type === "theme" && !state.themes.includes(name)) state.themes.push(name);
        if (type === "category" && !state.categories.includes(name)) state.categories.push(name);
        save(); closeSheet(); haptic("success"); toast("Criado"); renderLibrary();
      }
    });

    if ("speechSynthesis" in window) {
      refreshVoices();
      speechSynthesis.onvoiceschanged = () => { refreshVoices(); if (route === "settings") renderSettings(); };
    }
  }

  async function registerSW() {
    if ("serviceWorker" in navigator) {
      try { await navigator.serviceWorker.register("./sw.js"); } catch (err) { console.warn("SW:", err); }
    }
  }

  /* ═══════════════════════════════════════
     TEMPLATES — starter content packs
     ═══════════════════════════════════════ */
  const TEMPLATES = {
    abundancia: {
      label: "Abundância",
      icon: "coins",
      desc: "Prosperidade e merecimento",
      affirmations: [
        "Eu mereço receber em abundância pelo valor que entrego.",
        "Dinheiro flui até mim de formas esperadas e inesperadas.",
        "Minha relação com dinheiro é leve, consciente e expansiva.",
        "Eu vejo oportunidades onde outros veem obstáculos.",
        "Eu sou um canal de prosperidade para mim e para os meus."
      ],
      beliefs: [
        { current: "Dinheiro é difícil de ganhar", new: "Eu aprendo a criar valor e receber melhor a cada dia" },
        { current: "Eu não mereço ter muito", new: "Eu mereço prosperidade na exata medida do que ofereço" }
      ]
    },
    saude: {
      label: "Saúde",
      icon: "heartbeat",
      desc: "Corpo, energia e vitalidade",
      affirmations: [
        "Meu corpo é forte, sábio e se cura naturalmente.",
        "Eu honro meu corpo com escolhas que me nutrem.",
        "Cada respiração me traz mais energia e clareza.",
        "Meu sono é profundo e restaurador.",
        "Eu cuido de mim com a mesma dedicação que cuido dos outros."
      ],
      beliefs: [
        { current: "Não tenho tempo para mim", new: "Eu sou prioridade na minha agenda" },
        { current: "Minha saúde é frágil", new: "Meu corpo responde com vitalidade ao cuidado que ofereço" }
      ]
    },
    foco: {
      label: "Disciplina",
      icon: "target",
      desc: "Foco e consistência",
      affirmations: [
        "Eu começo pequeno e volto rápido ao eixo.",
        "Disciplina é o caminho que escolho por amor ao meu futuro.",
        "Eu termino o que começo com presença e cuidado.",
        "Hoje eu faço uma coisa importante muito bem feita.",
        "Eu sou consistente, mesmo quando ninguém está vendo."
      ],
      beliefs: [
        { current: "Eu sempre procrastino", new: "Eu começo pequeno e construo momentum" },
        { current: "Não consigo manter o foco", new: "Eu treino minha atenção como treino qualquer músculo" }
      ]
    },
    relacionamentos: {
      label: "Relações",
      icon: "users-three",
      desc: "Vínculos saudáveis",
      affirmations: [
        "Eu atraio pessoas que vibram comigo em verdade e respeito.",
        "Eu escuto antes de responder.",
        "Eu sou amor recebendo amor.",
        "Meus limites são uma forma de cuidado mútuo.",
        "Eu me comunico com clareza, gentileza e firmeza."
      ],
      beliefs: [
        { current: "Eu preciso agradar para ser amado", new: "Eu sou amado pelo que sou, não pelo que faço" },
        { current: "Não posso confiar nas pessoas", new: "Eu escolho com discernimento quem entra na minha vida" }
      ]
    }
  };

  function applyTemplates(keys) {
    const now = nowIso();
    keys.forEach(k => {
      const tpl = TEMPLATES[k];
      if (!tpl) return;
      tpl.affirmations.forEach(text => {
        state.affirmations.push({
          id: id(), title: text.slice(0, 54), text,
          theme: tpl.label, category: "", tags: [],
          favorite: false, createdAt: now, updatedAt: now
        });
      });
      tpl.beliefs.forEach(b => {
        state.beliefs.push({
          id: id(), title: b.current.slice(0, 54), type: "transicao",
          current: b.current, newBelief: b.new, trigger: "", root: "",
          evidenceOld: "", evidenceNew: "", script: b.new, intensity: 5,
          theme: tpl.label, category: "", tags: [],
          favorite: false, createdAt: now, updatedAt: now
        });
      });
      if (!state.themes.includes(tpl.label)) state.themes.push(tpl.label);
    });
  }

  /* ═══════════════════════════════════════
     ONBOARDING — 3-step first-run
     ═══════════════════════════════════════ */
  let onbStep = 0;
  let onbName = "";
  let onbTemplates = new Set();

  function startOnboarding() {
    onbStep = 0;
    onbName = state.settings.userName || "";
    onbTemplates = new Set();
    const el = $("#onboarding");
    if (!el) return;
    el.hidden = false;
    el.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    renderOnboarding();
  }

  function renderOnboarding() {
    const stage = $("#onbStage");
    const dots = $$("#onboarding .onb-dot");
    dots.forEach((d, i) => d.classList.toggle("active", i === onbStep));
    const nextBtn = $("#onbNext");
    const skipBtn = $("#onbSkip");

    if (onbStep === 0) {
      stage.innerHTML = `
        <div class="onb-icon">${icon("sparkle", "fill")}</div>
        <h1 class="onb-title">Bem-vindo ao seu painel mental</h1>
        <p class="onb-text">Um espaço silencioso para reprogramar afirmações, crenças e insights — tudo permanece no seu dispositivo.</p>
      `;
      nextBtn.innerHTML = `Começar ${icon("arrow-right")}`;
      skipBtn.style.visibility = "hidden";
    } else if (onbStep === 1) {
      stage.innerHTML = `
        <div class="onb-icon">${icon("user", "fill")}</div>
        <h1 class="onb-title">Como gostaria de ser chamado?</h1>
        <p class="onb-text">Para personalizar saudações ao longo do dia.</p>
        <div class="onb-input">
          <input id="onbNameInput" type="text" placeholder="Seu primeiro nome" maxlength="40" value="${esc(onbName)}" autofocus>
        </div>
      `;
      setTimeout(() => $("#onbNameInput")?.focus(), 100);
      $("#onbNameInput")?.addEventListener("input", e => { onbName = e.target.value; });
      nextBtn.innerHTML = `Continuar ${icon("arrow-right")}`;
      skipBtn.style.visibility = "visible";
    } else if (onbStep === 2) {
      stage.innerHTML = `
        <div class="onb-icon">${icon("books", "fill")}</div>
        <h1 class="onb-title">Quer começar com algum tema?</h1>
        <p class="onb-text">Pacotes de afirmações e crenças prontas. Toque para selecionar.</p>
        <div class="onb-templates">
          ${Object.entries(TEMPLATES).map(([k, t]) => `
            <button type="button" class="onb-tpl ${onbTemplates.has(k) ? "selected" : ""}" data-tpl="${k}">
              ${icon(t.icon)}
              <b>${esc(t.label)}</b>
              <span>${esc(t.desc)}</span>
            </button>
          `).join("")}
        </div>
      `;
      $$(".onb-tpl").forEach(b => b.addEventListener("click", () => {
        const k = b.dataset.tpl;
        if (onbTemplates.has(k)) onbTemplates.delete(k);
        else onbTemplates.add(k);
        haptic("light");
        b.classList.toggle("selected");
      }));
      nextBtn.innerHTML = onbTemplates.size ? `Concluir ${icon("check")}` : `Pular e concluir ${icon("check")}`;
      skipBtn.style.visibility = "visible";
    }
  }

  function advanceOnboarding() {
    haptic("light");
    if (onbStep === 0) { onbStep = 1; renderOnboarding(); return; }
    if (onbStep === 1) {
      state.settings.userName = onbName.trim().slice(0, 40);
      onbStep = 2; renderOnboarding(); return;
    }
    if (onbStep === 2) finishOnboarding();
  }

  function finishOnboarding() {
    if (onbTemplates.size) applyTemplates([...onbTemplates]);
    state.settings.onboarded = true;
    save();
    haptic("success");
    $("#onboarding").hidden = true;
    document.body.style.overflow = "";
    toast(state.settings.userName ? `Bem-vindo, ${state.settings.userName.split(" ")[0]}` : "Tudo pronto");
    render();
  }

  /* ═══════════════════════════════════════
     SHARE — render affirmation as image
     ═══════════════════════════════════════ */
  async function shareAffirmation(item) {
    haptic("medium");
    const W = 1080, H = 1080;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");

    // background
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#0a0a0c");
    grad.addColorStop(1, "#1a1a2e");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // accent glow
    const glow = ctx.createRadialGradient(W * 0.3, H * 0.2, 0, W * 0.3, H * 0.2, W * 0.6);
    glow.addColorStop(0, "rgba(94,92,230,0.25)");
    glow.addColorStop(1, "rgba(94,92,230,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // text wrap helper
    const text = item.text || item.title || "";
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // dynamic font size based on text length
    const len = text.length;
    const fontSize = len > 180 ? 44 : len > 120 ? 56 : len > 70 ? 68 : 80;
    ctx.font = `400 ${fontSize}px "Fraunces", Georgia, serif`;

    const maxW = W * 0.78;
    const words = text.split(" ");
    const lines = [];
    let line = "";
    for (const w of words) {
      const test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW) {
        if (line) lines.push(line);
        line = w;
      } else line = test;
    }
    if (line) lines.push(line);

    const lineHeight = fontSize * 1.25;
    const totalH = lines.length * lineHeight;
    const startY = (H - totalH) / 2;
    lines.forEach((l, i) => ctx.fillText(l, W / 2, startY + i * lineHeight + lineHeight / 2));

    // bottom signature
    ctx.font = '500 28px "Inter", system-ui, sans-serif';
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    ctx.fillText("painel mental", W / 2, H - 80);

    // open sheet with preview + actions
    const dataUrl = canvas.toDataURL("image/png");
    openSheet("Compartilhar", "Afirmação", `
      <div class="share-preview">
        <img src="${dataUrl}" alt="Preview" style="max-width:300px; border-radius: 16px; box-shadow: var(--shadow-md);">
        <div class="card-actions" style="justify-content:center">
          <button class="primary-btn" id="shareNative">${icon("share-network")} Compartilhar</button>
          <button class="ghost-btn" id="shareDownload">${icon("download-simple")} Baixar</button>
        </div>
      </div>
    `);

    $("#shareDownload").onclick = () => {
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `afirmacao-${todayIso()}.png`;
      a.click();
      haptic("success");
      toast("Imagem salva");
    };

    $("#shareNative").onclick = async () => {
      try {
        const blob = await (await fetch(dataUrl)).blob();
        const file = new File([blob], `afirmacao-${todayIso()}.png`, { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text: text, title: "Afirmação" });
          haptic("success");
        } else if (navigator.share) {
          await navigator.share({ text: text + " — painel mental", title: "Afirmação" });
        } else {
          await navigator.clipboard.writeText(text + " — painel mental");
          toast("Texto copiado");
        }
      } catch (e) {
        if (e.name !== "AbortError") toast("Não foi possível compartilhar");
      }
    };
  }

  /* ═══════════════════════════════════════
     CONTEXT MENU — long-press
     ═══════════════════════════════════════ */
  const ctxMenu = $("#contextMenu");
  let pressTimer = null;
  let pressedEl = null;

  function openContextMenu(item, type) {
    haptic("medium");
    const body = $("#contextBody");
    const isAff = type === "affirmation";
    const isBel = type === "belief";
    const isIns = type === "insight";
    const isImg = type === "image";

    body.innerHTML = `
      ${isAff ? `<button class="ctx-action" data-ctx="speak">${icon("speaker-high")} Ouvir</button>` : ""}
      ${isBel ? `<button class="ctx-action" data-ctx="speak">${icon("speaker-high")} Ouvir</button>` : ""}
      ${isIns ? `<button class="ctx-action" data-ctx="speak">${icon("speaker-high")} Ouvir</button>` : ""}
      ${isAff ? `<button class="ctx-action" data-ctx="share">${icon("share-network")} Compartilhar</button>` : ""}
      <button class="ctx-action" data-ctx="favorite">${icon(item.favorite ? "star" : "star", item.favorite ? "fill" : "regular")} ${item.favorite ? "Remover dos favoritos" : "Favoritar"}</button>
      <button class="ctx-action" data-ctx="edit">${icon("pencil-simple")} Editar</button>
      <button class="ctx-action danger" data-ctx="delete">${icon("trash")} Excluir</button>
    `;

    if (typeof ctxMenu.showModal === "function") ctxMenu.showModal();
    else ctxMenu.setAttribute("open", "");

    body.querySelectorAll(".ctx-action").forEach(b => b.addEventListener("click", () => {
      const action = b.dataset.ctx;
      ctxMenu.close();
      if (action === "speak") {
        if (isAff) speakText(item.text, item.title || "Afirmação");
        if (isBel) speakText(`${item.current || ""}. ${item.newBelief || ""}. ${item.script || ""}`, item.title || "Crença");
        if (isIns) speakText(`${item.title || ""}. ${item.text || ""}`, item.title || "Insight");
      }
      if (action === "share" && isAff) shareAffirmation(item);
      if (action === "favorite") {
        const arr = isAff ? "affirmations" : isBel ? "beliefs" : isIns ? "insights" : "board";
        const x = state[arr].find(i => i.id === item.id);
        if (x) x.favorite = !x.favorite;
        save(); render();
      }
      if (action === "edit") {
        if (isAff) affirmationForm(item);
        if (isBel) beliefForm(item);
        if (isIns) insightForm(item);
        if (isImg) imageForm(item);
      }
      if (action === "delete") {
        if (confirm("Excluir?")) {
          const arr = isAff ? "affirmations" : isBel ? "beliefs" : isIns ? "insights" : "board";
          state[arr] = state[arr].filter(x => x.id !== item.id);
          save(); render(); toast("Excluído"); haptic("medium");
        }
      }
    }));
  }

  function setupLongPress() {
    document.addEventListener("pointerdown", e => {
      const card = e.target.closest("[data-press-context]");
      if (!card) return;
      pressedEl = card;
      card.classList.add("pressing");
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => {
        if (pressedEl !== card) return;
        const data = card.dataset.pressContext.split(":");
        const type = data[0];
        const itemId = data[1];
        const arr = type === "affirmation" ? "affirmations" : type === "belief" ? "beliefs" : type === "insight" ? "insights" : "board";
        const item = state[arr].find(x => x.id === itemId);
        if (item) openContextMenu(item, type);
      }, 480);
    });
    const cancel = () => {
      clearTimeout(pressTimer);
      if (pressedEl) { pressedEl.classList.remove("pressing"); pressedEl = null; }
    };
    document.addEventListener("pointerup", cancel);
    document.addEventListener("pointerleave", cancel);
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("scroll", cancel, true);
  }

  /* ═══════════════════════════════════════
     PULL TO REFRESH (Today screen)
     ═══════════════════════════════════════ */
  function setupPullToRefresh() {
    let startY = 0, currentY = 0, pulling = false;
    const indicator = document.createElement("div");
    indicator.className = "ptr-indicator";
    indicator.innerHTML = icon("arrow-down");
    document.body.appendChild(indicator);

    const threshold = 80;

    document.addEventListener("touchstart", e => {
      if (route !== "today") return;
      if (window.scrollY > 0) return;
      startY = e.touches[0].clientY;
      pulling = true;
    }, { passive: true });

    document.addEventListener("touchmove", e => {
      if (!pulling) return;
      currentY = e.touches[0].clientY;
      const diff = currentY - startY;
      if (diff <= 0) { indicator.classList.remove("pulling", "ready"); return; }
      const progress = Math.min(diff / threshold, 1.4);
      indicator.classList.add("pulling");
      indicator.classList.toggle("ready", diff >= threshold);
      indicator.style.transform = `translate(-50%, ${Math.min(diff * 0.6, 60)}px)`;
    }, { passive: true });

    document.addEventListener("touchend", () => {
      if (!pulling) return;
      pulling = false;
      const diff = currentY - startY;
      if (diff >= threshold) {
        indicator.classList.add("refreshing");
        haptic("medium");
        setTimeout(() => {
          if (route === "today") render();
          indicator.classList.remove("pulling", "ready", "refreshing");
          indicator.style.transform = "";
          haptic("light");
        }, 600);
      } else {
        indicator.classList.remove("pulling", "ready");
        indicator.style.transform = "";
      }
    });
  }

  /* ═══════════════════════════════════════
     LOCAL REMINDER (notification)
     ═══════════════════════════════════════ */
  let reminderTimer = null;
  function scheduleReminder() {
    if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = null; }
    const time = state.settings.reminderTime;
    if (!time || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    const [h, m] = time.split(":").map(Number);
    if (isNaN(h) || isNaN(m)) return;
    const now = new Date();
    const target = new Date();
    target.setHours(h, m, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 1);
    const ms = target - now;
    reminderTimer = setTimeout(() => {
      try {
        new Notification("Painel Mental", {
          body: "Hora da sua prática diária 🌿",
          icon: "./icon-192.svg",
          tag: "daily-practice",
          silent: false
        });
      } catch {}
      scheduleReminder();
    }, ms);
  }

  async function requestReminderPermission(time) {
    if (!("Notification" in window)) return toast("Notificações indisponíveis");
    let perm = Notification.permission;
    if (perm === "default") perm = await Notification.requestPermission();
    if (perm !== "granted") {
      state.settings.reminderTime = "";
      save();
      return toast("Permissão negada");
    }
    state.settings.reminderTime = time;
    save();
    scheduleReminder();
    toast(`Lembrete às ${time}`);
  }

  /* ═══════════════════════════════════════
     URL SHORTCUTS (PWA shortcuts)
     ═══════════════════════════════════════ */
  function handleUrlAction() {
    const params = new URLSearchParams(location.search);
    const action = params.get("action");
    if (!action) return;
    history.replaceState({}, "", location.pathname);
    setTimeout(() => {
      if (action === "quick") startQuickSession();
      if (action === "add-affirmation") affirmationForm();
    }, 200);
  }

  applySettings();
  bind();
  render();
  registerSW();

  if (!state.settings.onboarded) {
    setTimeout(startOnboarding, 200);
  } else {
    handleUrlAction();
  }

  setupLongPress();
  setupPullToRefresh();
  scheduleReminder();
})();
