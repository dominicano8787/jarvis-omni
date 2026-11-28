/* Jarvis guest mode.
 *
 * Anyone can use Jarvis here with their OWN API key. The key lives only in this browser
 * (sessionStorage by default, localStorage if they tick "remember") and is sent only to the
 * provider they chose, directly from this page. guest.html's Content-Security-Policy makes
 * every other destination unreachable, so the key cannot be sent anywhere else.
 * Nothing here touches the owner's private Jarvis, its keys, notes or tools.
 */
"use strict";

const $ = (id) => document.getElementById(id);

const PROVIDERS = {
  anthropic: {
    model: "claude-sonnet-5-5",
    help: 'Get a key at console.anthropic.com → API keys. It starts with "sk-ant-".',
  },
  openai: {
    model: "gpt-4.1-mini",
    help: 'Get a key at platform.openai.com → API keys. It starts with "sk-".',
  },
  gemini: {
    model: "gemini-2.5-flash",
    help: "Get a key at aistudio.google.com → Get API key.",
  },
  openrouter: {
    model: "openrouter/auto",
    help: 'Get a key at openrouter.ai → Keys. It starts with "sk-or-". Model names look like "anthropic/claude-sonnet-5-5".',
  },
};

const MAX_TURNS = 30;            // older turns are dropped so a long chat doesn't keep growing the bill
const MAX_TOKENS = 2048;

/* ───────── storage: every access guarded, the page works without it ───────── */
function store(kind) {
  try { return kind === "local" ? window.localStorage : window.sessionStorage; } catch { return null; }
}
function get(kind, k) { try { return store(kind)?.getItem(k) ?? ""; } catch { return ""; } }
function put(kind, k, v) { try { store(kind)?.setItem(k, v); } catch { /* private mode etc. */ } }
function drop(kind, k) { try { store(kind)?.removeItem(k); } catch { /* ignore */ } }

const PREFS = "jarvis_guest_prefs";
const keyName = (p) => `jarvis_guest_key_${p}`;

function loadPrefs() {
  try { return JSON.parse(get("local", PREFS) || "{}"); } catch { return {}; }
}
function savePrefs(prefs) { put("local", PREFS, JSON.stringify(prefs)); }

function readKey(provider) { return get("session", keyName(provider)) || get("local", keyName(provider)); }
function writeKey(provider, key, remember) {
  drop("session", keyName(provider)); drop("local", keyName(provider));
  if (key) put(remember ? "local" : "session", keyName(provider), key);
}
function forgetAllKeys() {
  for (const p of Object.keys(PROVIDERS)) { drop("session", keyName(p)); drop("local", keyName(p)); }
}

/* ───────── state ───────── */
const prefs = Object.assign({ provider: "anthropic", models: {}, callme: "", remember: false }, loadPrefs());
const history = [];              // {role: "user"|"assistant", text}
let controller = null;

/* ───────── settings panel ───────── */
const ui = {
  settings: $("settings"), toggle: $("btn-settings"), form: $("settings-form"),
  provider: $("provider"), key: $("key"), model: $("model"), callme: $("callme"),
  remember: $("remember"), help: $("key-help"), forget: $("btn-forget"),
  chat: $("chat"), welcome: $("welcome"), composer: $("composer"), input: $("input"),
  send: $("btn-send"), stop: $("btn-stop"), clear: $("btn-clear"),
};

function showSettings(open) {
  ui.settings.hidden = !open;
  ui.toggle.setAttribute("aria-expanded", String(open));
  if (open) (ui.key.value ? ui.input : ui.key).focus();
}

function fillSettings() {
  const p = ui.provider.value = prefs.provider in PROVIDERS ? prefs.provider : "anthropic";
  ui.model.value = prefs.models[p] || PROVIDERS[p].model;
  ui.key.value = readKey(p);
  ui.help.textContent = PROVIDERS[p].help;
  ui.callme.value = prefs.callme || "";
  ui.remember.checked = !!prefs.remember;
}

ui.toggle.onclick = () => showSettings(ui.settings.hidden);
ui.provider.onchange = () => {
  const p = ui.provider.value;
  ui.model.value = prefs.models[p] || PROVIDERS[p].model;
  ui.key.value = readKey(p);
  ui.help.textContent = PROVIDERS[p].help;
};
ui.form.onsubmit = (e) => {
  e.preventDefault();
  const p = ui.provider.value;
  prefs.provider = p;
  prefs.models[p] = ui.model.value.trim() || PROVIDERS[p].model;
  prefs.callme = ui.callme.value.trim().slice(0, 40);
  prefs.remember = ui.remember.checked;
  savePrefs(prefs);
  writeKey(p, ui.key.value.trim(), prefs.remember);
  showSettings(false);
  ui.input.focus();
};
ui.forget.onclick = () => {
  forgetAllKeys();
  ui.key.value = "";
  addMessage("jarvis", "Your keys are wiped from this browser.");
};

/* ───────── rendering (everything escaped before any formatting) ───────── */
function esc(s) {
  return String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function md(src) {
  const fences = [];
  let s = esc(src).replace(/```[\w+-]*\n([\s\S]*?)```/g, (_, code) => {
    fences.push(`<pre><code>${code.replace(/\n$/, "")}</code></pre>`);
    return `\u0000${fences.length - 1}\u0000`;
  });
  s = s.replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>');
  s = s.split(/\n{2,}/).map((c) => (c.trim().startsWith("\u0000") ? c.trim() : `<p>${c.trim().replace(/\n/g, "<br>")}</p>`)).join("");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => fences[+i]);
}

function addMessage(kind, text) {
  ui.welcome?.remove();
  const el = document.createElement("div");
  el.className = `msg ${kind}`;
  if (kind === "jarvis") el.innerHTML = md(text); else el.textContent = text;
  ui.chat.appendChild(el);
  toBottom();
  return el;
}

function toBottom() { window.scrollTo(0, document.documentElement.scrollHeight); }

function setBusy(busy) {
  ui.send.disabled = busy;
  ui.send.hidden = busy;
  ui.stop.hidden = !busy;
}

/* ───────── providers ───────── */
function systemPrompt() {
  const name = prefs.callme ? ` Address the user as "${prefs.callme}".` : "";
  return "You are J.A.R.V.I.S., a calm, capable and concise AI assistant with a dry, polite wit. " +
    "Give direct, accurate answers; use short paragraphs and code blocks where helpful. " +
    "You are running in guest mode on the user's own API key: you have no access to anyone's files, " +
    "accounts, devices or private notes, and you should not pretend otherwise." + name;
}

function request(provider, key, model, turns) {
  const sys = systemPrompt();
  if (provider === "anthropic") {
    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01",
                 "anthropic-dangerous-direct-browser-access": "true" },
      body: { model, max_tokens: MAX_TOKENS, system: sys, stream: true,
              messages: turns.map((t) => ({ role: t.role, content: t.text })) },
      pick: (ev) => (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" ? ev.delta.text : "")
        || (ev.type === "error" ? Promise.reject(new Error(ev.error?.message || "The provider reported an error.")) : ""),
    };
  }
  if (provider === "gemini") {
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: { systemInstruction: { parts: [{ text: sys }] }, generationConfig: { maxOutputTokens: MAX_TOKENS },
              contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })) },
      pick: (ev) => (ev.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join(""),
    };
  }
  const base = provider === "openrouter" ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1";
  const headers = { "content-type": "application/json", authorization: `Bearer ${key}` };
  if (provider === "openrouter") headers["X-Title"] = "Jarvis Guest";
  return {
    url: `${base}/chat/completions`,
    headers,
    body: { model, stream: true, max_tokens: MAX_TOKENS,
            messages: [{ role: "system", content: sys }, ...turns.map((t) => ({ role: t.role, content: t.text }))] },
    pick: (ev) => ev.choices?.[0]?.delta?.content || "",
  };
}

async function explain(res) {
  let detail = "";
  try {
    const j = await res.json();
    detail = j.error?.message || j.error?.status || j.message || (typeof j.error === "string" ? j.error : "");
  } catch { /* not JSON */ }
  if (res.status === 401 || res.status === 403) return `The provider refused the key (${res.status}). Check it under Key & model.${detail ? " " + detail : ""}`;
  if (res.status === 404) return `The provider doesn't recognise that model (${res.status}). Check the model name under Key & model.${detail ? " " + detail : ""}`;
  if (res.status === 429) return `The provider says you've hit a rate or credit limit (429).${detail ? " " + detail : ""}`;
  return `The provider returned an error (${res.status}).${detail ? " " + detail : ""}`;
}

/* Server-sent events: blocks separated by a blank line, payload on "data:" lines. */
async function* sse(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let cut;
    while ((cut = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, cut); buf = buf.slice(cut + 2);
      const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!data || data === "[DONE]") continue;
      try { yield JSON.parse(data); } catch { /* keep-alive or partial */ }
    }
  }
}

/* ───────── chat ───────── */
async function ask(text) {
  const provider = prefs.provider in PROVIDERS ? prefs.provider : "anthropic";
  const key = readKey(provider);
  if (!key) {
    addMessage("error", "Add your API key first, under Key & model.");
    fillSettings(); showSettings(true);
    return;
  }
  history.push({ role: "user", text });
  addMessage("user", text);
  const turns = history.slice(-MAX_TURNS * 2);
  const out = addMessage("jarvis", "");
  out.classList.add("typing");
  let answer = "";
  controller = new AbortController();
  setBusy(true);
  try {
    const r = request(provider, key, prefs.models[provider] || PROVIDERS[provider].model, turns);
    const res = await fetch(r.url, { method: "POST", headers: r.headers, body: JSON.stringify(r.body),
                                     signal: controller.signal, referrerPolicy: "no-referrer", credentials: "omit" });
    if (!res.ok || !res.body) throw new Error(await explain(res));
    for await (const ev of sse(res.body)) {
      const piece = await r.pick(ev);
      if (piece) {
        answer += piece;
        out.innerHTML = md(answer);
        toBottom();
      }
    }
    if (!answer) throw new Error("The provider sent back an empty reply.");
    history.push({ role: "assistant", text: answer });
  } catch (err) {
    if (err.name === "AbortError") {
      if (answer) history.push({ role: "assistant", text: answer });
      else { out.remove(); history.pop(); }
    } else {
      if (!answer) { out.remove(); history.pop(); }
      const msg = err instanceof TypeError
        ? "No reply from the provider. Most often the key was refused (some providers hide the reason from browsers): " +
          "check the key and model under Key & model. Otherwise your network or a browser extension may be blocking it."
        : err.message;
      addMessage("error", msg);
    }
  } finally {
    out.classList.remove("typing");
    controller = null;
    setBusy(false);
    ui.input.focus();
  }
}

ui.composer.onsubmit = (e) => {
  e.preventDefault();
  const text = ui.input.value.trim();
  if (!text || controller) return;
  ui.input.value = "";
  grow();
  ask(text);
};
ui.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ui.composer.requestSubmit(); }
});
function grow() { ui.input.style.height = "auto"; ui.input.style.height = `${Math.min(ui.input.scrollHeight, window.innerHeight * 0.4)}px`; }
ui.input.addEventListener("input", grow);
ui.stop.onclick = () => controller?.abort();
ui.clear.onclick = () => {
  controller?.abort();
  history.length = 0;
  ui.chat.textContent = "";
  addMessage("jarvis", "Fresh start. What can I do for you?");
};

/* ───────── boot ───────── */
fillSettings();
if (!readKey(ui.provider.value)) showSettings(true);
