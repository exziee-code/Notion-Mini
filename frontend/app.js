const API = "http://127.0.0.1:8000";
const PATHS = {
  register: "/register/",
  login: "/user/login/",
  me: "/user/me",
  pages: "/pages/",
};

const $ = (id) => document.getElementById(id);

let pages = [];
let selectedId = null;
let registering = false;

async function api(path, options = {}) {
  const token = localStorage.getItem("token");
  const headers = { ...options.headers };

  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(API + path, { ...options, headers });

  if (res.status === 401 && token) logout();
  return res;
}

async function errorDetail(res) {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return body.detail;
  } catch {}

  return "";
}

/* ---------- Login and registration ---------- */

function setMode(register) {
  registering = register;
  $("auth-title").textContent = register ? "Create account" : "Log in";
  $("auth-submit").textContent = register ? "Create account" : "Log in";
  $("auth-switch").textContent = register
    ? "I already have an account"
    : "Create an account";

  $("username").hidden = !register;
  $("username").required = register;
  $("password").autocomplete = register
    ? "new-password"
    : "current-password";

  $("auth-error").textContent = "";
}

function showAuth() {
  $("app").hidden = true;
  $("auth").hidden = false;
  setMode(false);
}

function logout() {
  localStorage.removeItem("token");
  pages = [];
  selectedId = null;
  showAuth();
}

$("auth-switch").addEventListener("click", () => setMode(!registering));
$("logout").addEventListener("click", logout);

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("auth-error").textContent = "";

  const email = $("email").value.trim();
  const password = $("password").value;

  try {
    if (registering) {
      const res = await api(PATHS.register, {
        method: "POST",
        body: JSON.stringify({
          username: $("username").value.trim(),
          email,
          password,
        }),
      });

      if (!res.ok) {
        $("auth-error").textContent =
          (await errorDetail(res)) || "Could not create the account.";
        return;
      }
    }

    const res = await api(PATHS.login, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      $("auth-error").textContent = "Wrong email or password.";
      return;
    }

    const data = await res.json();
    localStorage.setItem("token", data.Token ?? data.access_token);
    await start();
  } catch (err) {
    console.error(err);
    $("auth-error").textContent =
      "Cannot reach the server. Is the backend running?";
  }
});

/* ---------- Sidebar and page list ---------- */

async function start() {
  const meRes = await api(PATHS.me);

  if (!meRes.ok) return showAuth();

  const me = await meRes.json();
  $("user-name").textContent = me.username;

  const listRes = await api(PATHS.pages);

  if (listRes.ok) {
    pages = await listRes.json();
  } else {
    pages = [];
    alert(
      `Could not load your pages (status ${listRes.status}). Check the uvicorn terminal.`,
    );
  }

  selectedId = pages[0]?.id ?? null;

  $("auth").hidden = true;
  $("app").hidden = false;
  render();
}

function render() {
  renderList();
  renderPage();
}

function renderList() {
  $("page-list").replaceChildren(
    ...pages.map((p) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className =
        "page-item" + (p.id === selectedId ? " active" : "");
      item.textContent = p.title || "Untitled";

      item.addEventListener("click", () => {
        selectedId = p.id;
        render();
      });

      return item;
    }),
  );
}

/* ---------- Saving ---------- */

function setStatus(text, isError = false) {
  const el = $("save-status");

  if (!el) return;

  el.textContent = text;
  el.style.color = isError ? "#e03e3e" : "";
}

const saveTimers = new Map();

function scheduleSave(page) {
  setStatus("Saving...");
  clearTimeout(saveTimers.get(page.id));

  saveTimers.set(
    page.id,
    setTimeout(() => savePage(page), 600),
  );
}

async function savePage(page) {
  try {
    const res = await api(PATHS.pages + page.id, {
      method: "PUT",
      body: JSON.stringify({
        title: page.title,
        content: page.content,
      }),
    });

    if (!res.ok) {
      if (page.id === selectedId) {
        setStatus(
          `Could not save (status ${res.status}).`,
          true,
        );
      }
      return;
    }

    const saved = await res.json();
    page.updated_at = saved.updated_at;

    if (page.id === selectedId) {
      setStatus(
        "Last edited " +
          new Date(saved.updated_at).toLocaleString(),
      );
    }
  } catch (err) {
    console.error(err);

    if (page.id === selectedId) {
      setStatus(
        "Could not save. Is the backend running?",
        true,
      );
    }
  }
}

async function deletePage(page) {
  if (
    !confirm(
      `Delete "${page.title || "Untitled"}"? This cannot be undone.`,
    )
  ) {
    return;
  }

  try {
    const res = await api(PATHS.pages + page.id, {
      method: "DELETE",
    });

    if (!res.ok) {
      const detail = await errorDetail(res);
      alert(
        `Could not delete the page (status ${res.status}). ${detail}`,
      );
      return;
    }

    clearTimeout(saveTimers.get(page.id));
    saveTimers.delete(page.id);

    pages = pages.filter((p) => p.id !== page.id);
    selectedId = pages[0]?.id ?? null;
    render();
  } catch (err) {
    console.error(err);
    alert(
      "The request failed. Check the uvicorn terminal and the browser console (F12).",
    );
  }
}

/* ---------- Safe page HTML and images ---------- */

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function editedText(page) {
  return (
    "Last edited " +
    new Date(page.updated_at).toLocaleString()
  );
}

function safePageHTML(html) {
  const doc = new DOMParser().parseFromString(
    html || "",
    "text/html",
  );

  const allowedTags = new Set([
    "P",
    "DIV",
    "BR",
    "B",
    "STRONG",
    "I",
    "EM",
    "U",
    "UL",
    "OL",
    "LI",
  ]);

  const holder = document.createElement("div");

  function copyNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.nodeValue);
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return document.createDocumentFragment();
    }

    if (node.tagName === "IMG") {
      try {
        const url = new URL(
          node.getAttribute("src") || "",
          API,
        );
        const apiUrl = new URL(API);

        if (
          url.origin === apiUrl.origin &&
          url.pathname.startsWith("/uploads/")
        ) {
          const img = document.createElement("img");
          img.src = url.href;
          img.alt = "Image on this page";
          img.className = "inline-image";
          return img;
        }
      } catch {}

      return document.createDocumentFragment();
    }

    const result = allowedTags.has(node.tagName)
      ? document.createElement(node.tagName.toLowerCase())
      : document.createDocumentFragment();

    for (const child of node.childNodes) {
      result.append(copyNode(child));
    }

    return result;
  }

  for (const child of doc.body.childNodes) {
    holder.append(copyNode(child));
  }

  return holder.innerHTML;
}

async function loadImages(page) {
  if (page.images) return;

  try {
    const res = await api(
      `${PATHS.pages}${page.id}/images`,
    );

    if (res.ok) {
      page.images = await res.json();
    }
  } catch (err) {
    console.error(err);
  }
}

function renderGallery(page) {
  const gallery = $("gallery");

  if (!gallery || page.id !== selectedId) return;

  gallery.replaceChildren(
    ...(page.images || []).map((image) => {
      const shot = document.createElement("figure");
      shot.className = "shot";

      const pic = document.createElement("img");
      pic.src = `${API}/uploads/${image.filename}`;
      pic.alt = "Image on this page";

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";

      remove.addEventListener("click", () =>
        removeImage(page, image),
      );

      shot.append(pic, remove);
      return shot;
    }),
  );
}

async function uploadImage(
  page,
  file,
  body,
  savedRange,
) {
  if (file.size > MAX_IMAGE_BYTES) {
    alert(
      "That image is larger than 5 MB. Choose a smaller one.",
    );
    return;
  }

  setStatus("Uploading image...");

  try {
    const form = new FormData();
    form.append("file", file);

    const res = await api(
      `${PATHS.pages}${page.id}/images`,
      {
        method: "POST",
        body: form,
      },
    );

    if (!res.ok) {
      const detail = await errorDetail(res);
      alert(
        `Could not upload the image (status ${res.status}). ${detail}`,
      );
      return;
    }

    const image = await res.json();

    page.images = [
      ...(page.images || []),
      image,
    ];

    insertInlineImage(body, image, savedRange);

    page.content = body.innerHTML;
    scheduleSave(page);
    renderGallery(page);
  } catch (err) {
    console.error(err);
    alert(
      "The upload failed. Check the uvicorn terminal and the browser console (F12).",
    );
  } finally {
    if (page.id === selectedId) {
      setStatus(editedText(page));
    }
  }
}

function insertInlineImage(body, image, savedRange) {
  body.focus();

  let range;

  if (
    savedRange &&
    body.contains(savedRange.commonAncestorContainer)
  ) {
    range = savedRange.cloneRange();
  } else {
    range = document.createRange();
    range.selectNodeContents(body);
    range.collapse(false);
  }

  range.deleteContents();

  const img = document.createElement("img");
  img.src = `${API}/uploads/${image.filename}`;
  img.alt = "Image on this page";
  img.className = "inline-image";

  const lineBreak = document.createElement("br");

  range.insertNode(lineBreak);
  lineBreak.before(img);

  range.setStartAfter(lineBreak);
  range.collapse(true);

  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

async function removeImage(page, image) {
  if (!confirm("Remove this image?")) return;

  try {
    const res = await api(
      `${PATHS.pages}${page.id}/images/${image.id}`,
      {
        method: "DELETE",
      },
    );

    if (!res.ok) {
      alert(
        `Could not remove the image (status ${res.status}).`,
      );
      return;
    }

    page.images = (page.images || []).filter(
      (i) => i.id !== image.id,
    );

    const body = $("page-body");

    if (body) {
      body.querySelectorAll("img").forEach((img) => {
        try {
          const url = new URL(img.src);
          if (url.pathname.endsWith(image.filename)) {
            img.remove();
          }
        } catch {}
      });

      page.content = body.innerHTML;
      scheduleSave(page);
    }

    renderGallery(page);
  } catch (err) {
    console.error(err);
    alert(
      "The request failed. Check the uvicorn terminal and the browser console (F12).",
    );
  }
}

/* ---------- Page editor ---------- */

function renderPage() {
  const view = $("page-view");
  const page = pages.find(
    (p) => p.id === selectedId,
  );

  if (!page) {
    const msg = document.createElement("p");
    msg.className = "empty";
    msg.textContent =
      "No pages yet. Click New page to create your first one.";

    view.replaceChildren(msg);
    return;
  }

  const title = document.createElement("input");
  title.className = "page-title";
  title.type = "text";
  title.placeholder = "Untitled";
  title.maxLength = 200;
  title.value = page.title;
  title.setAttribute("aria-label", "Page title");

  const meta = document.createElement("p");
  meta.id = "save-status";
  meta.className = "meta";
  meta.textContent = editedText(page);

  const body = document.createElement("div");
  body.id = "page-body";
  body.className = "page-body";
  body.contentEditable = "true";
  body.setAttribute("role", "textbox");
  body.setAttribute("aria-label", "Page text");
  body.setAttribute("aria-multiline", "true");
  body.dataset.placeholder = "Start typing...";
  body.innerHTML = safePageHTML(page.content);

  let savedRange = null;

  body.addEventListener("input", () => {
    page.content = body.innerHTML;
    scheduleSave(page);
  });

  body.addEventListener("blur", () => {
    const selection = window.getSelection();

    if (
      selection.rangeCount &&
      body.contains(selection.anchorNode)
    ) {
      savedRange =
        selection.getRangeAt(0).cloneRange();
    }
  });

  body.addEventListener("mouseup", () => {
    const selection = window.getSelection();

    if (
      selection.rangeCount &&
      body.contains(selection.anchorNode)
    ) {
      savedRange =
        selection.getRangeAt(0).cloneRange();
    }
  });

  body.addEventListener("keyup", () => {
    const selection = window.getSelection();

    if (
      selection.rangeCount &&
      body.contains(selection.anchorNode)
    ) {
      savedRange =
        selection.getRangeAt(0).cloneRange();
    }
  });

  title.addEventListener("input", () => {
    page.title = title.value;

    const active = $("page-list").querySelector(
      ".page-item.active",
    );

    if (active) {
      active.textContent =
        page.title || "Untitled";
    }

    scheduleSave(page);
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "link delete";
  remove.textContent = "Delete page";
  remove.addEventListener("click", () =>
    deletePage(page),
  );

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept =
    "image/png,image/jpeg,image/webp,image/gif";
  fileInput.hidden = true;

  fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    fileInput.value = "";

    if (file) {
      uploadImage(
        page,
        file,
        body,
        savedRange,
      );
    }
  });

  const add = document.createElement("button");
  add.type = "button";
  add.className = "link";
  add.textContent = "Add image";

  add.addEventListener("mousedown", () => {
    const selection = window.getSelection();

    if (
      selection.rangeCount &&
      body.contains(selection.anchorNode)
    ) {
      savedRange =
        selection.getRangeAt(0).cloneRange();
    }
  });

  add.addEventListener("click", () =>
    fileInput.click(),
  );

  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(add, remove, fileInput);

  const row = document.createElement("div");
  row.className = "row";
  row.append(meta, actions);

  const gallery = document.createElement("div");
  gallery.id = "gallery";
  gallery.className = "gallery";

  view.replaceChildren(title, row, body, gallery);

  loadImages(page).then(() =>
    renderGallery(page),
  );
}

/* ---------- Create pages ---------- */

$("new-page").addEventListener("click", async () => {
  try {
    const res = await api(PATHS.pages, {
      method: "POST",
      body: "{}",
    });

    if (!res.ok) {
      const detail = await errorDetail(res);
      alert(
        `Could not create the page (status ${res.status}). ${detail}`,
      );
      return;
    }

    const page = await res.json();

    pages.unshift(page);
    selectedId = page.id;
    render();
  } catch (err) {
    console.error(err);
    alert(
      "The request failed. Check the uvicorn terminal and the browser console (F12).",
    );
  }
});

/* ---------- Start ---------- */

if (localStorage.getItem("token")) {
  start().catch((err) => {
    console.error(err);
    showAuth();
    $("auth-error").textContent =
      "Cannot reach the server. Is the backend running?";
  });
} else {
  showAuth();
}