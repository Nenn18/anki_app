(() => {
  "use strict";

  // ===== 設定（使いながら調整してよい） =====
  // 段階ごとの「次に出すまでの日数」。0＝当日、1＝1日後 …
  const INTERVALS = [0, 1, 3, 7, 14];
  const MAX_LEVEL = INTERVALS.length - 1;
  const STORAGE_KEY = "apFlashcards.v1";
  const FIELDS = [
    "ネットワーク", "セキュリティ", "データベース", "ハードウェア・システム構成",
    "マネジメント", "ストラテジ・法務", "開発技術",
  ];
  const OSI = [
    [7, "アプリケーション層"], [6, "プレゼンテーション層"], [5, "セッション層"],
    [4, "トランスポート層"], [3, "ネットワーク層"], [2, "データリンク層"], [1, "物理層"],
  ];

  // ===== 日付（端末のローカル日付で扱う） =====
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => fmt(new Date());
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return fmt(d); };

  // ===== 保存 =====
  let cards = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw).cards;
    } catch (e) { console.error(e); }
    const t = today();
    const seeded = (window.INITIAL_CARDS || []).map((c) => ({
      confusables: "", source: "", category: "",
      ...c, level: 0, nextReview: t, lastReviewed: null, createdAt: t,
    }));
    persist(seeded);
    return seeded;
  }
  function persist(list = cards) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, cards: list }));
  }
  const newId = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ===== 画面切り替え =====
  const $ = (id) => document.getElementById(id);
  const views = ["home", "study", "done", "manage", "edit"];
  function show(name) {
    views.forEach((v) => { $("view-" + v).hidden = v !== name; });
    window.scrollTo(0, 0);
  }
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg; el.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 1800);
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fillFieldSelect(sel, allLabel) {
    const opts = allLabel ? [`<option value="">${allLabel}</option>`] : [];
    FIELDS.forEach((f) => opts.push(`<option value="${esc(f)}">${esc(f)}</option>`));
    sel.innerHTML = opts.join("");
  }

  // ===== ホーム =====
  const isDue = (c) => c.nextReview <= today();
  function dueCards(field) {
    return cards.filter((c) => isDue(c) && (!field || c.field === field));
  }
  function renderHome() {
    const field = $("study-field").value;
    const due = dueCards(field);
    $("due-count").textContent = due.length;
    const scope = cards.filter((c) => !field || c.field === field);
    $("due-sub").textContent = `${field || "全分野"}：全${scope.length}枚中`;
    $("btn-start").disabled = due.length === 0;
    $("btn-start").textContent = due.length ? "学習をはじめる" : "今日の分は完了";

    const counts = INTERVALS.map((_, lv) => scope.filter((c) => c.level === lv).length);
    const max = Math.max(1, ...counts);
    $("level-bars").innerHTML = counts.map((n, lv) => `
      <div class="level-row">
        <span>段階${lv}<small style="color:var(--muted)">（${INTERVALS[lv]}日）</small></span>
        <div class="level-track"><div class="level-fill" style="width:${(n / max) * 100}%"></div></div>
        <span class="level-num">${n}</span>
      </div>`).join("");
  }

  // ===== 学習セッション =====
  // queue: 出題待ちのカードID。「忘れてた」は末尾に戻して後半にもう一度出す。
  let session = null;

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function startSession() {
    const due = dueCards($("study-field").value);
    if (!due.length) return;
    session = {
      queue: shuffle(due.map((c) => c.id)),
      total: due.length,
      done: new Set(),      // 「覚えてた」で終わったカード
      rated: new Set(),     // このセッションで1回以上評価したカード（段階の更新は初回のみ）
      forgot: new Set(),
      flipped: false,
    };
    show("study");
    renderCard();
  }

  const byId = (id) => cards.find((c) => c.id === id);
  const layersOf = (cat) => [...String(cat || "").matchAll(/L([1-7])/g)].map((m) => Number(m[1]));

  function siblingsOf(card) {
    const layers = layersOf(card.category);
    let label, list;
    if (layers.length) {
      label = `同じ層（L${layers.join("・L")}）の仲間`;
      list = cards.filter((c) => c.id !== card.id && layersOf(c.category).some((l) => layers.includes(l)));
    } else {
      const head = (card.category || "").split("／")[0];
      label = `同じ分類（${head || card.field}）の仲間`;
      list = cards.filter((c) => c.id !== card.id && c.field === card.field && (c.category || "").split("／")[0] === head);
    }
    return { label, list: list.slice(0, 10) };
  }

  function renderCard() {
    const id = session.queue[0];
    const c = byId(id);
    session.flipped = false;
    const finished = session.done.size;
    $("progress-fill").style.width = `${(finished / session.total) * 100}%`;
    $("progress-text").textContent = `${finished} / ${session.total}`;

    $("card").classList.remove("flipped");
    $("card-field").textContent = c.field;
    $("card-level").textContent = `段階${c.level}`;
    $("card-retry").hidden = !session.rated.has(id);
    $("card-term").textContent = c.term;
    $("card-back").hidden = true;
    $("rate-bar").hidden = true;
    $("flip-bar").hidden = false;
  }

  function flip() {
    if (!session || session.flipped) return;
    const c = byId(session.queue[0]);
    session.flipped = true;
    $("card").classList.add("flipped");

    $("back-category").textContent = c.category || "（未設定）";
    const layers = layersOf(c.category);
    $("back-osi").innerHTML = layers.length
      ? OSI.map(([n, name]) => `<div class="osi-layer${layers.includes(n) ? " on" : ""}"><b>L${n}</b><span>${name}</span></div>`).join("")
      : "";
    $("back-description").textContent = c.description;
    $("row-confusables").hidden = !c.confusables;
    $("back-confusables").textContent = c.confusables;
    const sib = siblingsOf(c);
    $("row-siblings").hidden = !sib.list.length;
    $("siblings-label").textContent = sib.label;
    $("back-siblings").innerHTML = sib.list.map((s) => `<span>${esc(s.term)}</span>`).join("");
    $("back-source").textContent = c.source || "—";

    $("card-back").hidden = false;
    $("flip-bar").hidden = true;
    $("rate-bar").hidden = false;
  }

  function rate(remembered) {
    if (!session || !session.flipped) return;
    const id = session.queue.shift();
    const c = byId(id);
    const first = !session.rated.has(id);
    session.rated.add(id);
    c.lastReviewed = today();

    if (remembered) {
      if (first) {
        c.level = Math.min(MAX_LEVEL, c.level + 1);
        c.nextReview = addDays(INTERVALS[c.level]);
      } else {
        // 一度忘れて、後半で思い出せたカード：段階0のまま明日もう一度
        c.nextReview = addDays(Math.max(1, INTERVALS[c.level]));
      }
      session.done.add(id);
    } else {
      c.level = 0;
      c.nextReview = today();
      session.forgot.add(id);
      session.queue.push(id); // 後半にもう一度
    }
    persist();

    if (session.queue.length === 0) finishSession();
    else renderCard();
  }

  function finishSession() {
    const forgotTerms = [...session.forgot].map((id) => byId(id)?.term).filter(Boolean);
    $("done-text").textContent = forgotTerms.length
      ? `${session.total}枚を学習しました。忘れていたのは${forgotTerms.length}枚です。`
      : `${session.total}枚すべて覚えていました！`;
    $("done-forgot").innerHTML = forgotTerms.map((t) => `<li>${esc(t)}</li>`).join("");
    session = null;
    show("done");
  }

  // ===== カード管理 =====
  function renderManage() {
    const q = $("manage-search").value.trim().toLowerCase();
    const field = $("manage-field").value;
    const list = cards
      .filter((c) => !field || c.field === field)
      .filter((c) => !q || [c.term, c.description, c.category, c.confusables].join(" ").toLowerCase().includes(q));
    $("manage-count").textContent = `${list.length}枚`;
    $("manage-list").innerHTML = list.map((c) => `
      <li data-id="${esc(c.id)}">
        <div class="li-top"><span class="li-term">${esc(c.term)}</span>
          <span class="li-level">段階${c.level}・次 ${esc(c.nextReview.slice(5).replace("-", "/"))}</span></div>
        <div class="li-sub">${esc(c.field)}${c.category ? "／" + esc(c.category) : ""}</div>
      </li>`).join("");
  }

  let editingId = null;
  function openEdit(id) {
    editingId = id;
    const f = $("edit-form");
    f.reset();
    const c = id ? byId(id) : null;
    $("edit-title").textContent = c ? "カードを編集" : "カードを追加";
    $("btn-delete").hidden = !c;
    ["term", "description", "field", "category", "confusables", "source"].forEach((k) => {
      f.elements[k].value = c ? (c[k] || "") : "";
    });
    if (!c) f.elements.field.value = $("manage-field").value || FIELDS[0];
    $("edit-status").textContent = c
      ? `段階${c.level}／次の出題 ${c.nextReview}／最終学習 ${c.lastReviewed || "未学習"}／作成 ${c.createdAt}`
      : "";
    const cats = [...new Set(cards.map((x) => x.category).filter(Boolean))].sort();
    $("category-options").innerHTML = cats.map((x) => `<option value="${esc(x)}">`).join("");
    show("edit");
    if (!c) f.elements.term.focus();
  }

  function saveEdit(e) {
    e.preventDefault();
    const f = $("edit-form");
    const data = {};
    ["term", "description", "field", "category", "confusables", "source"].forEach((k) => { data[k] = f.elements[k].value.trim(); });
    if (!data.term || !data.description) { toast("用語と一言説明は必須です"); return; }
    if (editingId) {
      Object.assign(byId(editingId), data);
    } else {
      const t = today();
      cards.push({ id: newId(), ...data, level: 0, nextReview: t, lastReviewed: null, createdAt: t });
    }
    persist();
    toast(editingId ? "保存しました" : "追加しました");
    show("manage"); renderManage();
  }

  function deleteCard() {
    const c = byId(editingId);
    if (!c || !confirm(`「${c.term}」を削除します。元に戻せません。よろしいですか？`)) return;
    cards = cards.filter((x) => x.id !== editingId);
    persist();
    toast("削除しました");
    show("manage"); renderManage();
  }

  // ===== 書き出し・読み込み =====
  function exportJson() {
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), cards }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ap-flashcards-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const list = Array.isArray(data) ? data : data.cards;
        if (!Array.isArray(list) || !list.every((c) => c && c.id && c.term && c.description)) throw new Error("形式が違います");
        if (!confirm(`${list.length}枚のカードで、今のデータ（${cards.length}枚と学習状況）を置き換えます。よろしいですか？`)) return;
        const t = today();
        cards = list.map((c) => ({ field: FIELDS[0], category: "", confusables: "", source: "", level: 0, nextReview: t, lastReviewed: null, createdAt: t, ...c }));
        persist();
        renderHome();
        toast("読み込みました");
      } catch (err) {
        alert("読み込めませんでした：" + err.message);
      }
    };
    reader.readAsText(file);
  }

  // ===== イベント =====
  fillFieldSelect($("study-field"), "すべての分野");
  fillFieldSelect($("manage-field"), "すべての分野");
  fillFieldSelect($("edit-form").elements.field);

  $("study-field").addEventListener("change", renderHome);
  $("btn-start").addEventListener("click", startSession);
  $("btn-manage").addEventListener("click", () => { show("manage"); renderManage(); });
  $("btn-export").addEventListener("click", exportJson);
  $("btn-import").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", (e) => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ""; });

  $("card").addEventListener("click", flip);
  $("btn-flip").addEventListener("click", flip);
  $("btn-remember").addEventListener("click", () => rate(true));
  $("btn-forgot").addEventListener("click", () => rate(false));
  $("btn-quit").addEventListener("click", () => {
    if (session && session.done.size < session.total && !confirm("学習を中断してホームに戻りますか？（評価済みの分は保存されています）")) return;
    session = null; show("home"); renderHome();
  });
  $("btn-done-home").addEventListener("click", () => { show("home"); renderHome(); });

  $("btn-manage-back").addEventListener("click", () => { show("home"); renderHome(); });
  $("manage-search").addEventListener("input", renderManage);
  $("manage-field").addEventListener("change", renderManage);
  $("manage-list").addEventListener("click", (e) => { const li = e.target.closest("li[data-id]"); if (li) openEdit(li.dataset.id); });
  $("btn-add").addEventListener("click", () => openEdit(null));
  $("btn-edit-back").addEventListener("click", () => { show("manage"); renderManage(); });
  $("edit-form").addEventListener("submit", saveEdit);
  $("btn-delete").addEventListener("click", deleteCard);

  // PC用キーボード操作：Space/Enter＝裏を見る、→/J＝覚えてた、←/F＝忘れてた
  document.addEventListener("keydown", (e) => {
    if ($("view-study").hidden || !session) return;
    if (!session.flipped && (e.key === " " || e.key === "Enter")) { e.preventDefault(); flip(); }
    else if (session.flipped && (e.key === "ArrowRight" || e.key === "j")) rate(true);
    else if (session.flipped && (e.key === "ArrowLeft" || e.key === "f")) rate(false);
  });

  renderHome();

  // ホーム画面に追加したとき・オフラインのときのためのService Worker（http(s)で開いたときだけ）
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js");
  }
})();
