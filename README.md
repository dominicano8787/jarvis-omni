# Jarvis

The public front door for Jarvis, a personal AI assistant.

**Site:** https://dominicano8787.github.io/jarvis-omni/

| Page | What it is |
|---|---|
| `index.html` | Home page: links to guest mode and the owner's sign-in. |
| `guest.html` | **Guest mode.** Anyone can chat with Jarvis using their own Anthropic, OpenAI, Google Gemini or OpenRouter API key. |
| `google.html`, `privacy.html` | About page and privacy policy (used for the Google sign-in review). |
| `sw.js` | Retires the old app's offline cache on devices that still have it. Nothing registers it. |

## Guest mode and keys

- The visitor's key is stored only in their own browser: for the open tab by default, or on the device if they tick "Remember my key". "Forget my key" wipes it.
- The browser sends the key straight to the provider the visitor picked. It never reaches this site, GitHub, or the owner's computer.
- The page's Content-Security-Policy allows network requests only to `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com` and `openrouter.ai`, and runs no third-party script.
- Usage is billed to the visitor's own provider account.

**Never put an API key in this repository.** Everything here is public.

## The owner's Jarvis

The full Jarvis (the Knowledge Galaxy server) runs on the owner's PC and lives in a separate private repository. It is reachable remotely at `jarvis.dojarvis.us` through a Cloudflare Tunnel, behind three locks: a Cloudflare Access email code limited to the owner's address, a password, and an authenticator code.

## Publishing

Pushing to `main` runs `.github/workflows/jarvis-pages-deploy.yml`, which publishes the repository root to GitHub Pages.

The earlier "J.A.R.V.I.S. Omni" HUD app, its Windows installer, Android app and FastAPI server were retired on 28 November 2026. They remain in this repository's git history.
