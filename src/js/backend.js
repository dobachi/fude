// backend.js - Abstraction layer for Tauri commands
//
// Detection strategy:
// The URL protocol is the most reliable way to detect Tauri on all platforms:
// - tauri: protocol (Linux/macOS) or https://tauri.localhost (Windows)
// When in a Tauri webview, use __TAURI_INTERNALS__.invoke directly.
// If __TAURI_INTERNALS__ is not yet available (Windows timing issue tauri#12990),
// wait briefly for it to become available before falling back to HTTP.

import {
  authHeaders,
  captureTokenFromUrl,
  clearToken,
  isAuthenticated,
  isRejected,
  reportLockout,
} from './browser-token.js';
import { isRemotePath, imageMime } from './core/remote-path.js';

// Detect whether we're running inside a Tauri webview.
//
// Prefer the runtime-injected globals (`window.isTauri` / `__TAURI_INTERNALS__`),
// which Tauri sets in every webview regardless of the URL scheme. The URL check
// is kept only as a fallback: on some Linux/WebKitGTK builds (e.g. WSLg) the
// location is neither `tauri:` nor `tauri.localhost`, so a URL-only check
// misfired and dropped the app into HTTP-fallback "browser" mode — breaking
// file/config/session access and native dialogs even though the Tauri IPC
// bridge was right there.
function isTauriWebview() {
  if (typeof window === 'undefined') return false;
  if (window.isTauri === true || window.__TAURI_INTERNALS__ || window.__TAURI__) {
    return true;
  }
  return window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost';
}

// Wait for __TAURI_INTERNALS__ to become available (handles Windows timing issue)
let _internalsReady = null;
function waitForInternals() {
  if (_internalsReady) return _internalsReady;
  _internalsReady = new Promise((resolve) => {
    if (window.__TAURI_INTERNALS__) {
      resolve(window.__TAURI_INTERNALS__);
      return;
    }
    // Poll briefly for the runtime to inject __TAURI_INTERNALS__
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      if (window.__TAURI_INTERNALS__) {
        clearInterval(interval);
        resolve(window.__TAURI_INTERNALS__);
      } else if (attempts >= 50) {
        // 500ms max
        clearInterval(interval);
        resolve(null);
      }
    }, 10);
  });
  return _internalsReady;
}

const NOT_AUTHORIZED =
  'Not authorized. Reopen Fude using the URL printed by fude-browser (it contains ?token=...).';

/**
 * Seconds from a Retry-After header (delta-seconds form, which is what
 * fude-browser sends). Null when absent or unparseable.
 * @param {string|null} value
 * @returns {number|null}
 */
export function retryAfterSeconds(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.ceil(n) : null;
}

/**
 * POST to a browser-mode API endpoint and return the (ok) Response.
 *
 * The server requires a session token on every /api/* call; without it the
 * same endpoints would let anyone who can reach the port read and write the
 * user's files. Auth failures are handled here, once, for every caller.
 */
async function httpApi(cmd, args) {
  // Once the key has been rejected, further calls cannot succeed until the
  // page is reopened with a fresh one; stop instead of hammering the server.
  if (isRejected()) throw new Error(NOT_AUTHORIZED);
  const base = window.location.origin || 'http://localhost:3000';
  const res = await fetch(`${base}/api/${cmd}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(args || {}),
  });
  if (!res.ok) {
    if (res.status === 401) {
      // Stale or absent token. Drop it and raise the alarm once, centrally:
      // callers catch their own errors, so without this a missing token just
      // looks like "save does nothing".
      clearToken();
      throw new Error(NOT_AUTHORIZED);
    }
    if (res.status === 429) {
      // Locked out after too many failed keys. Every call fails the same way
      // until it expires; say so once, centrally, with how long it lasts.
      const retryAfterSec = retryAfterSeconds(res.headers.get('Retry-After'));
      reportLockout(retryAfterSec);
      throw new Error('This device is temporarily locked out by the server.');
    }
    throw new Error(`Backend call failed: ${cmd}`);
  }
  return res;
}

async function doInvoke(cmd, args) {
  if (isTauriWebview()) {
    const internals = await waitForInternals();
    if (internals?.invoke) {
      return args !== undefined ? internals.invoke(cmd, args) : internals.invoke(cmd);
    }
    // __TAURI_INTERNALS__ not available even after waiting — should not happen
    console.error('Tauri webview detected but __TAURI_INTERNALS__ not available');
  }
  const res = await httpApi(cmd, args);
  return res.json();
}

// Export isTauriWebview for use in app.js
export { isTauriWebview as isLocalTauri };
export { captureTokenFromUrl, isAuthenticated };

// Whether an in-app update can complete here (see src-tauri/src/updater_env.rs).
// Desktop-only: browser mode has no local install to replace, and the HTTP
// fallback has no such endpoint, so it reports null ("undecidable") instead.
export async function updateEnv() {
  if (!isTauriWebview()) return null;
  return doInvoke('update_env');
}

// Files under `remote://host/...` live on a machine whose `fude-cli` agent
// is connected to this GUI; the host forwards these calls to it. Only what
// the editor needs for an open tab is routed — tree, read, write, watch.

/**
 * Listen for `event` sent to this window only (`emit_to` it), not to any
 * window: the plain `listen` of '@tauri-apps/api/event' hears every target,
 * so a request meant for one window would act in all of them.
 * @param {string} event
 * @param {(event: { payload: any }) => void} handler
 * @returns {Promise<() => void>} unlisten
 */
export async function listenToThisWindow(event, handler) {
  const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  return getCurrentWebviewWindow().listen(event, handler);
}

export async function readFile(path) {
  if (isRemotePath(path)) return doInvoke('remote_read_file', { path });
  return doInvoke('read_file', { path });
}

export async function writeFile(path, content) {
  if (isRemotePath(path)) return doInvoke('remote_write_file', { path, content });
  return doInvoke('write_file', { path, content });
}

export async function renamePath(from, to) {
  return doInvoke('rename_path', { from, to });
}

export async function deletePath(path) {
  return doInvoke('delete_path', { path });
}

export async function createFile(path) {
  return doInvoke('create_file', { path });
}

export async function createDirectory(path) {
  return doInvoke('create_directory', { path });
}

export async function copyImageToAssets(srcPath, docPath) {
  // Tauri v2 maps snake_case Rust params to camelCase JS keys.
  return doInvoke('copy_image_to_assets', { srcPath, docPath });
}

export async function saveImageBytes(bytes, docPath, ext) {
  if (isTauriWebview()) return doInvoke('save_image_bytes', { bytes, docPath, ext });
  // Over HTTP a JSON number array is 3-4x the image size; base64 is 1.33x.
  return doInvoke('save_image_bytes', { base64: bytesToBase64(bytes), docPath, ext });
}

/**
 * Base64 of a byte array, in slices so a large image does not overflow the
 * argument limit of String.fromCharCode.
 * @param {ArrayLike<number>} bytes
 * @returns {string}
 */
export function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  let bin = '';
  const STEP = 0x8000;
  for (let i = 0; i < u8.length; i += STEP) {
    bin += String.fromCharCode.apply(null, u8.subarray(i, i + STEP));
  }
  return globalThis.btoa(bin);
}

export async function writeTempFile(path, content) {
  return doInvoke('write_temp_file', { path, content });
}

export async function deleteTempFile(path) {
  return doInvoke('delete_temp_file', { path });
}

export async function checkTempFiles(paths) {
  return doInvoke('check_temp_files', { paths });
}

export async function readDirTree(path, showAllFiles) {
  const cmd = isRemotePath(path) ? 'remote_read_dir_tree' : 'read_dir_tree';
  return doInvoke(cmd, { path, showAllFiles: showAllFiles || false });
}

export async function saveSession(session) {
  return doInvoke('save_session', { session });
}

export async function loadSession() {
  return doInvoke('load_session');
}

export async function loadWorkspaces() {
  return doInvoke('load_workspaces');
}

export async function saveWorkspaces(store) {
  return doInvoke('save_workspaces', { store });
}

export async function getConfig() {
  return doInvoke('get_config');
}

export async function saveConfig(config) {
  return doInvoke('save_config', { config });
}

export async function setApiKey(key) {
  return doInvoke('set_api_key', { key });
}

export async function deleteApiKey() {
  return doInvoke('delete_api_key');
}

export async function getOpenDir() {
  return doInvoke('get_open_dir');
}

/**
 * Browser mode only: `{open_dir, root}` from fude-browser's launch options.
 * The desktop app has neither, so it gets null without a round trip.
 * @returns {Promise<{open_dir: string|null, root: string|null} | null>}
 */
/**
 * Browser mode only: an image file's bytes as a Blob, for showing local images
 * (an <img> cannot send the auth header, so it cannot load them directly).
 * The desktop app uses Tauri's asset protocol instead and never calls this.
 * @param {string} path absolute path
 * @returns {Promise<Blob>}
 */
export async function readImageBlob(path) {
  // A file on a remote agent's machine: its bytes come back base64-encoded
  // over the agent connection (the asset protocol only reaches local files).
  if (isRemotePath(path)) {
    const b64 = await doInvoke('remote_read_bytes', { path });
    return new Blob([base64ToBytes(b64)], { type: imageMime(path) });
  }
  const res = await httpApi('read_image_file', { path });
  return res.blob();
}

/**
 * The bytes of a base64 string.
 * @param {string} b64
 * @returns {Uint8Array}
 */
export function base64ToBytes(b64) {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function getStartupDirs() {
  if (isTauriWebview()) return null;
  return doInvoke('get_startup_dirs');
}

export async function browseDir(path) {
  return doInvoke('browse_dir', { path: path || '' });
}

export async function watchFile(path) {
  if (isRemotePath(path)) return doInvoke('remote_watch_file', { path });
  return doInvoke('watch_file', { path });
}

export async function unwatchFile(path) {
  if (isRemotePath(path)) return doInvoke('remote_unwatch_file', { path });
  return doInvoke('unwatch_file', { path });
}

/** Hosts whose `fude-cli` agent is connected (desktop only). */
export async function remoteHosts() {
  if (!isTauriWebview()) return [];
  return doInvoke('remote_hosts');
}

/**
 * Run `fude-cli setup HOST` from the app (desktop only): prepare an ssh host
 * so `fude FILE` there opens here. `checkOnly` changes nothing and only asks
 * the host whether it reaches this Fude. Resolves to `{ ok, log }`.
 */
export async function remoteSetup(host, checkOnly = false) {
  if (!isTauriWebview()) throw new Error('デスクトップ版でのみ使えます');
  return doInvoke('remote_setup', { host, checkOnly });
}

/**
 * Open `path` on ssh host `host` in this window, without logging in there
 * first (desktop only; the host must have been set up). Resolves to
 * `{ ok, log }`.
 */
export async function remoteOpen(host, path) {
  if (!isTauriWebview()) throw new Error('デスクトップ版でのみ使えます');
  return doInvoke('remote_open', { host, path });
}

/**
 * Hold the way back (the ssh forward) from each set-up host, and from no
 * other: call after the saved host list changed. Resolves to the states
 * `[{ host, up, last_error }]`.
 */
export async function remoteHoldsSync() {
  if (!isTauriWebview()) return [];
  return doInvoke('remote_holds_sync');
}

/** How the forward of each set-up host stands: `[{ host, up, last_error }]`. */
export async function remoteHoldsStatus() {
  if (!isTauriWebview()) return [];
  return doInvoke('remote_holds_status');
}

/** The host names in the ssh config of the machine that runs ssh for this app. */
export async function sshHostCandidates() {
  if (!isTauriWebview()) return [];
  return doInvoke('ssh_host_candidates');
}

/**
 * What `partial` could be completed to on `host` (null: inside the WSL
 * distro `distro`, else the one of WSL integration). Resolves to a list of
 * paths; empty when it cannot be asked.
 */
export async function remoteComplete(host, partial, distro = null) {
  if (!isTauriWebview()) return [];
  return doInvoke('remote_complete', { host: host || null, distro: distro || null, partial });
}

/** The agents connected to this window: `[{ id, host, roots }]`. */
export async function remoteConnections() {
  if (!isTauriWebview()) return [];
  return doInvoke('remote_connections');
}

/** End the connection `id`. Resolves to false when it was already gone. */
export async function remoteDisconnect(id) {
  if (!isTauriWebview()) return false;
  return doInvoke('remote_disconnect', { id });
}

/**
 * Open `path` inside the WSL distro `distro` (null: the one of WSL
 * integration); its fude-cli is put there first if it is missing. Resolves
 * to `{ ok, log }`.
 */
export async function wslOpen(distro, path) {
  if (!isTauriWebview()) throw new Error('デスクトップ版でのみ使えます');
  return doInvoke('wsl_open', { distro: distro || null, path });
}

/**
 * WSL integration (Windows desktop only): the app keeps `fude-cli bridge`
 * running in a WSL distro so files opened there, and in ssh sessions started
 * there, appear in this window. Resolves to
 * `{ supported, distros, distro, running, log }`; `supported` is false
 * everywhere but Windows.
 */
export async function wslBridgeStatus(withDistros = false) {
  if (!isTauriWebview())
    return { supported: false, distros: [], distro: null, running: false, log: '' };
  return doInvoke('wsl_bridge_status', { withDistros });
}

/** Switch WSL integration to `distro` (null = off). Resolves to the new status. */
export async function wslBridgeSet(distro) {
  if (!isTauriWebview()) throw new Error('デスクトップ版でのみ使えます');
  return doInvoke('wsl_bridge_set', { distro: distro || null });
}

// A remote folder is watched by the agent that serves it, which reports
// through the same `directory-changed` event as the local watcher.
export async function watchDirectory(path) {
  if (isRemotePath(path)) return doInvoke('remote_watch_directory', { path });
  return doInvoke('watch_directory', { path });
}

export async function unwatchDirectory(path) {
  if (isRemotePath(path)) return doInvoke('remote_unwatch_directory', { path });
  return doInvoke('unwatch_directory', { path });
}

/** Open a new editor window, optionally loading `path`. Tauri-only. */
export async function newWindow(path) {
  return doInvoke('new_window', { path: path || null, remote: null });
}

// ── Downloadable extensions ────────────────────────────────

export async function fetchExtensionManifest() {
  return doInvoke('fetch_extension_manifest');
}

export async function extensionStatus(id) {
  return doInvoke('extension_status', { id });
}

export async function extensionFilePath(id, rel) {
  return doInvoke('extension_file_path', { id, rel });
}

export async function readExtensionFile(id, rel) {
  return doInvoke('read_extension_file', { id, rel });
}

export async function uninstallExtension(id) {
  return doInvoke('uninstall_extension', { id });
}

/**
 * Route one download event (`{status, progress, total, error}`, the same shape
 * from the Tauri event and from browser mode's event stream) to the callbacks.
 * @returns {boolean} true when the event ends the download
 */
export function dispatchDownloadEvent(payload, onProgress, onDone, onError) {
  const { status, progress, total, error } = payload || {};
  if (status === 'progress') {
    onProgress(progress, total);
    return false;
  }
  if (status === 'done') {
    onDone();
    return true;
  }
  if (status === 'error') {
    onError(new Error(error || 'Download failed'));
    return true;
  }
  return false;
}

/**
 * Download + install an extension, reporting byte progress.
 * Desktop: native downloader + Tauri events. Browser mode: fude-browser
 * downloads on the server and streams the same events back.
 * @param {string} id
 * @param {(progress: number, total: number) => void} onProgress
 * @param {() => void} onDone
 * @param {(err: Error) => void} onError
 */
export async function installExtension(id, onProgress, onDone, onError) {
  if (!isTauriWebview()) {
    await installExtensionHttp(id, onProgress, onDone, onError);
    return;
  }
  try {
    const internals = await waitForInternals();
    if (!internals?.invoke) throw new Error('Tauri IPC not available');
    const { listen } = await import('@tauri-apps/api/event');
    const requestId = `ext_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    const unlisten = await listen(`ext-download-${requestId}`, (event) => {
      if (dispatchDownloadEvent(event.payload, onProgress, onDone, onError)) unlisten();
    });

    await internals.invoke('install_extension', { id, requestId });
  } catch (err) {
    onError(toError(err));
  }
}

async function installExtensionHttp(id, onProgress, onDone, onError) {
  try {
    const res = await httpApi('install_extension', { id });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        let payload;
        try {
          payload = JSON.parse(line.slice(6));
        } catch {
          continue;
        }
        if (dispatchDownloadEvent(payload, onProgress, onDone, onError)) return;
      }
    }
    // The stream ended without a verdict (server stopped mid-download).
    onError(new Error('Download interrupted'));
  } catch (err) {
    onError(toError(err));
  }
}

export async function aiChat(messages, model) {
  return doInvoke('ai_chat', { messages, model });
}

export async function aiModels() {
  return doInvoke('ai_models');
}

/**
 * Stream AI chat response.
 * Browser mode: SSE via fetch. Tauri mode: invoke + event listener.
 */
export async function aiChatStream(messages, model, onChunk, onDone, onError, signal) {
  if (isTauriWebview()) {
    try {
      const internals = await waitForInternals();
      if (!internals?.invoke) throw new Error('Tauri IPC not available');

      const { listen } = await import('@tauri-apps/api/event');
      const requestId = `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`;

      const unlisten = await listen(`ai-stream-${requestId}`, (event) => {
        const { type, data } = event.payload;
        if (type === 'chunk') onChunk(data);
        else if (type === 'done') {
          unlisten();
          onDone();
        } else if (type === 'error') {
          unlisten();
          onError(new Error(data));
        }
      });

      if (signal) {
        signal.addEventListener('abort', () => {
          unlisten();
        });
      }

      await internals.invoke('ai_chat_stream', { messages, model, requestId });
    } catch (err) {
      // Tauri command errors arrive as plain strings (the Err(String) value
      // from #[tauri::command]), not Error instances. Wrap so consumers can
      // safely read .message instead of getting "undefined".
      onError(toError(err));
    }
  } else {
    // Browser mode: SSE via fetch
    const base = window.location.origin || 'http://localhost:3000';
    try {
      const res = await fetch(`${base}/api/ai_chat_stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ messages, model }),
        signal,
      });

      if (!res.ok) {
        if (res.status === 401) clearToken();
        const text = await res.text();
        onError(new Error(`AI request failed: ${text}`));
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') {
              onDone();
              return;
            }
            try {
              const parsed = JSON.parse(data);
              const content = parsed.choices?.[0]?.delta?.content;
              if (content) onChunk(content);
            } catch {
              if (data) onChunk(data);
            }
          }
        }
      }
      onDone();
    } catch (err) {
      if (err.name !== 'AbortError') onError(toError(err));
    }
  }
}

/**
 * Normalize a Tauri / fetch rejection to an Error instance. Tauri's
 * #[command] error path serializes to a plain string, which makes
 * `err.message` undefined downstream — surface the string as the message
 * instead so error UI shows what the backend actually said.
 */
function toError(err) {
  if (err instanceof Error) return err;
  if (typeof err === 'string') return new Error(err);
  if (err && typeof err === 'object' && 'message' in err) return new Error(String(err.message));
  try {
    return new Error(JSON.stringify(err));
  } catch {
    return new Error(String(err));
  }
}
