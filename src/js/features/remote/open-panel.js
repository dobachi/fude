// open-panel.js - the main part of the remote view (remote-view.js): open a
// folder or file on an ssh host, or inside WSL, in this window — and see and
// end the connections that are up. The app starts the far side's fude-cli
// itself and talks to it directly, so nothing has to be set up first.
import {
  hostError,
  addRecent,
  recentPaths,
  openTargets,
  pathSuggestions,
  commonPrefix,
  wslKey,
  wslDistroOf,
  destinationHint,
} from '../../core/setup-hosts.js';
import { parseRemoteSpec } from '../../core/remote-spec.js';

/**
 * The places opened from the view. `backend` needs getConfig() and
 * saveConfig().
 */
export function createRecentStore(backend, initial) {
  let list = addRecent(initial, '', '');
  return {
    list: () => list,
    paths: (host) => recentPaths(list, host),
    async add(host, path) {
      const next = addRecent(list, host, path);
      if (next.join('\n') === list.join('\n')) return;
      list = next;
      // Read-modify-write so settings saved elsewhere meanwhile are kept.
      const existing = await backend.getConfig();
      await backend.saveConfig({ ...existing, remote_recent: list });
    },
  };
}

export function openSectionHtml() {
  return `
    <div class="setting-group setting-remote remote-open-section">
      <div class="remote-open-form">
        <label class="remote-field-label" for="remote-target">接続先</label>
        <div class="remote-target-wrap">
          <select id="remote-target"></select>
          <input type="text" id="remote-target-host" list="remote-target-suggest" placeholder="ssh のホスト名（例: k16, user@host）" spellcheck="false" autocomplete="off" style="display:none" />
          <datalist id="remote-target-suggest"></datalist>
        </div>
        <span></span>
        <label class="remote-field-label" for="remote-open-path">パス</label>
        <div class="remote-path-wrap">
          <input type="text" id="remote-open-path" placeholder="フォルダ / ファイル（空欄はホーム。例: ~/notes）" spellcheck="false" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="remote-suggest" aria-expanded="false" />
          <ul class="remote-suggest" id="remote-suggest" role="listbox" style="display:none"></ul>
        </div>
        <button type="button" id="remote-open-btn">開く</button>
      </div>
      <small class="setting-hint remote-dest-hint" id="remote-dest-hint"></small>
      <small class="setting-hint remote-keys-hint">パスは入力中に候補が出ます。<kbd>Tab</kbd> で補完、<kbd>↑</kbd><kbd>↓</kbd> で選択、<kbd>Enter</kbd> で開きます。<code>ssh://host/path</code> や <code>host:/path</code> を貼ると、接続先とパスに分けて入ります。</small>
      <div class="remote-status" id="remote-open-status" role="status"></div>
      <pre class="remote-log" id="remote-open-log" style="display:none"></pre>
    </div>`;
}

export function connectionsHtml() {
  return `
    <div class="setting-group setting-remote remote-connections-section">
      <div class="remote-connections" id="remote-connections"></div>
      <small class="setting-hint">「開く」でその接続先を上の欄に入れます。切断しても、開いていたタブは残ります（もう一度開くまで保存はできません）。</small>
    </div>`;
}

const OTHER = 'other';
const sshValue = (host) => `ssh:${host}`;

/**
 * The destination a connection was made to, as the open section names it:
 * `{ kind: 'wsl', distro }` or `{ kind: 'ssh', host }` (the agent's own name
 * when this window did not start it).
 */
export function connectionDestination(conn) {
  const origin = String(conn?.origin || '');
  const distro = wslDistroOf(origin);
  if (distro) return { kind: 'wsl', distro };
  if (origin.startsWith('ssh:') && origin.length > 4) return { kind: 'ssh', host: origin.slice(4) };
  return { kind: 'ssh', host: String(conn?.host || '') };
}

/** How a connection is named in the list: its ssh host, or `WSL（DISTRO）`. */
export function connectionLabel(conn) {
  const d = connectionDestination(conn);
  return d.kind === 'wsl' ? `WSL（${d.distro}）` : d.host || String(conn?.host || '');
}

/**
 * Wire the open section inside `root`.
 * `backend` needs remoteOpen(host, path), wslOpen(distro, path) and
 * remoteComplete(hostOrNull, partial, distro). `opts`: `recent`
 * (createRecentStore), `setupHosts`, `onOpened()`, `debounce` (ms before a
 * completion is asked for), `preset` (`{ kind: 'ssh', host } | { kind:
 * 'wsl', distro? }` with `path`: the destination and path to start on).
 * Returns `{ setHosts, setCandidates, setWsl, pick }` for what changes while
 * the view is open.
 */
export function initOpenSection(root, backend, opts = {}) {
  const targetEl = root.querySelector('#remote-target');
  const hostEl = root.querySelector('#remote-target-host');
  const pathEl = root.querySelector('#remote-open-path');
  const suggestEl = root.querySelector('#remote-suggest');
  const btn = root.querySelector('#remote-open-btn');
  const statusEl = root.querySelector('#remote-open-status');
  const logEl = root.querySelector('#remote-open-log');
  if (!targetEl || !pathEl || !btn) return null;

  const recent = opts.recent;
  const debounce = opts.debounce ?? 200;
  let setupHosts = opts.setupHosts || [];
  let candidates = [];
  // The WSL distros installed (Windows), and the one of WSL integration.
  let wslDistros = [];
  let wslIntegration = null;
  let busy = false;
  // Whether the user has picked a destination or typed a path: from then on
  // a list that changes underneath keeps what is chosen.
  let chosen = false;
  const hintEl = root.querySelector('#remote-dest-hint');
  // A destination asked for from outside (the sidebar) wins over "the one
  // used last" until the user picks another.
  let preset = opts.preset && (opts.preset.kind === 'wsl' || opts.preset.host) ? opts.preset : null;

  /**
   * Put `value` in the path field with its end in view: the end is what
   * was just completed, and what is typed next. (A field filled from
   * script otherwise shows the start of a long path and hides the rest.)
   */
  const setPath = (value) => {
    pathEl.value = value;
    const end = value.length;
    try {
      pathEl.setSelectionRange(end, end);
    } catch {
      /* not focusable yet: the scroll below still applies */
    }
    pathEl.scrollLeft = pathEl.scrollWidth;
  };

  const setStatus = (text, kind, log) => {
    statusEl.textContent = text;
    statusEl.dataset.kind = kind || '';
    logEl.textContent = log || '';
    logEl.style.display = log ? '' : 'none';
  };

  // ── destination ──────────────────────────────────────────
  /** `{ kind: 'ssh', host }`, `{ kind: 'wsl', host: null, distro }`, or `{ error }`. */
  const destination = () => {
    const v = targetEl.value;
    const distro = wslDistroOf(v);
    if (distro) return { kind: 'wsl', host: null, distro, key: v, label: `WSL（${distro}）` };
    const host = v === OTHER ? hostEl.value.trim() : v.replace(/^ssh:/, '');
    const error = hostError(host);
    return error ? { error } : { kind: 'ssh', host, key: host, label: host };
  };

  /** The distro to start a WSL destination on when none is named. */
  const defaultDistro = () =>
    wslIntegration && wslDistros.includes(wslIntegration) ? wslIntegration : wslDistros[0] || null;

  const presetValue = () => {
    if (!preset) return null;
    if (preset.kind === 'wsl') {
      const d = preset.distro || defaultDistro();
      return d ? wslKey(d) : null;
    }
    return sshValue(preset.host);
  };

  const renderTargets = () => {
    const before = targetEl.value;
    targetEl.textContent = '';
    const hosts = openTargets(recent ? recent.list() : [], setupHosts, candidates);
    if (preset?.kind === 'ssh' && !hosts.includes(preset.host)) hosts.unshift(preset.host);
    // Grouped only when WSL is there too: a list of hosts alone needs no heading.
    const group = (label) => {
      if (!wslDistros.length) return targetEl;
      const g = document.createElement('optgroup');
      g.label = label;
      targetEl.appendChild(g);
      return g;
    };
    const add = (value, label, parent = targetEl) => {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      parent.appendChild(opt);
    };
    if (hosts.length) {
      const g = group('ssh ホスト');
      for (const h of hosts) add(sshValue(h), h, g);
    }
    if (wslDistros.length) {
      const g = group('WSL（この PC）');
      for (const d of wslDistros) add(wslKey(d), `WSL（${d}）`, g);
    }
    add(OTHER, '別のホストを入力…');
    // The same names, offered while one is typed into "another host".
    const suggestEl = root.querySelector('#remote-target-suggest');
    if (suggestEl) {
      suggestEl.textContent = '';
      for (const h of hosts) {
        const o = document.createElement('option');
        o.value = h;
        suggestEl.appendChild(o);
      }
    }
    const values = [...targetEl.options].map((o) => o.value);
    const asked = presetValue();
    // The destination used last.
    const last = recent ? recent.list()[0] : null;
    const lastHost = last ? last.split('\t')[0] : null;
    const lastDistro = wslDistroOf(lastHost);
    let want = null;
    if (lastDistro !== null) {
      // The old plain `wsl` meant the distro of WSL integration.
      const d = lastDistro || defaultDistro();
      if (d) want = wslKey(d);
    } else if (lastHost) {
      want = sshValue(lastHost);
    }
    let next;
    if (asked && values.includes(asked)) next = asked;
    // Until the user picks, a destination that arrives late (the WSL
    // distros are known a moment after the view opens) still wins.
    else if (!chosen && want && values.includes(want)) next = want;
    else if (values.includes(before)) next = before;
    else next = values[0];
    // What was filled in for the destination shown so far is not for this one.
    if (next !== before && !chosen && before) setPath('');
    targetEl.value = next;
    if (next === asked && typeof preset.path === 'string' && !pathEl.value) setPath(preset.path);
    onTargetChange(false);
  };

  function onTargetChange(clearPath) {
    hostEl.style.display = targetEl.value === OTHER ? '' : 'none';
    const dest = destination();
    if (clearPath) setPath('');
    // The place opened there last is the likeliest to be wanted again.
    if (!pathEl.value && !dest.error && recent) setPath(recent.paths(dest.key)[0] || '');
    if (hintEl) {
      hintEl.textContent = destinationHint(
        targetEl.value === OTHER ? { kind: 'other' } : dest.error ? { kind: 'other' } : dest,
      );
    }
    closeSuggest();
  }

  // ── path completion ──────────────────────────────────────
  let items = [];
  let active = -1;
  let asked = 0;
  let timer = null;

  function closeSuggest() {
    items = [];
    active = -1;
    suggestEl.textContent = '';
    suggestEl.style.display = 'none';
    pathEl.setAttribute('aria-expanded', 'false');
  }

  const renderSuggest = () => {
    suggestEl.textContent = '';
    items.forEach((text, i) => {
      const li = document.createElement('li');
      // The folder part is the same for most candidates; what tells them
      // apart is the name, so that is what stands out. Long paths wrap
      // (see style.css) instead of being cut off.
      const { dir, name } = splitForDisplay(text);
      if (dir) {
        const d = document.createElement('span');
        d.className = 'remote-suggest-dir';
        d.textContent = dir;
        li.appendChild(d);
      }
      const n = document.createElement('span');
      n.className = 'remote-suggest-name';
      n.textContent = name;
      li.appendChild(n);
      li.title = text;
      li.setAttribute('role', 'option');
      li.dataset.index = String(i);
      if (i === active) li.className = 'active';
      // mousedown, not click: the field must not lose focus first.
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        accept(i);
      });
      suggestEl.appendChild(li);
    });
    const open = items.length > 0;
    suggestEl.style.display = open ? '' : 'none';
    pathEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    suggestEl.querySelector('.active')?.scrollIntoView?.({ block: 'nearest' });
  };

  /** Ask the far side what the typed path could become, and show it. */
  async function suggest() {
    const dest = destination();
    if (dest.error) {
      closeSuggest();
      return;
    }
    const typed = pathEl.value;
    const mine = ++asked;
    let completions = [];
    try {
      completions = (await backend.remoteComplete(dest.host, typed, dest.distro ?? null)) || [];
    } catch {
      /* completion is a convenience: without it the recent places remain */
    }
    // A later keystroke, or a field that moved on, makes this answer stale.
    if (mine !== asked || pathEl.value !== typed) return;
    items = pathSuggestions(typed, recent ? recent.paths(dest.key) : [], completions);
    active = -1;
    renderSuggest();
  }

  const scheduleSuggest = () => {
    clearTimeout(timer);
    if (debounce <= 0) {
      suggest();
      return;
    }
    timer = setTimeout(suggest, debounce);
  };

  function accept(i) {
    const text = items[i];
    if (text == null) return;
    setPath(text);
    closeSuggest();
    pathEl.focus();
    // A directory invites the next level.
    if (text.endsWith('/')) scheduleSuggest();
  }

  /**
   * Start on `dest` (`{ kind: 'ssh', host } | { kind: 'wsl', distro }`) at
   * `path`: the destination is added to the list if it is not there.
   */
  function goTo(dest, path) {
    chosen = true;
    preset =
      dest.kind === 'wsl' ? { kind: 'wsl', distro: dest.distro } : { kind: 'ssh', host: dest.host };
    pathEl.value = '';
    renderTargets();
    setPath(path || '~');
  }

  /**
   * A one-line place (`ssh://host/path`, `host:/path`, pasted from an AI's
   * answer, say) typed into either field: split it into destination and path.
   * True when the field held one.
   */
  function absorbSpec(text) {
    const spec = parseRemoteSpec(text);
    if (!spec) return false;
    if (spec.error) {
      setStatus(spec.error, 'error');
      return true;
    }
    hostEl.value = '';
    goTo({ kind: 'ssh', host: spec.host }, spec.path);
    setStatus(`1 行指定を読みました: ${spec.host} ${spec.path || '~'}`, '');
    pathEl.focus();
    return true;
  }

  pathEl.addEventListener('input', () => {
    chosen = true;
    if (absorbSpec(pathEl.value)) return;
    scheduleSuggest();
  });
  hostEl.addEventListener('input', () => absorbSpec(hostEl.value));
  pathEl.addEventListener('focus', () => {
    if (!items.length) scheduleSuggest();
  });
  pathEl.addEventListener('blur', () => {
    clearTimeout(timer);
    asked++;
    closeSuggest();
  });
  pathEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      active = (active + step + items.length + (active < 0 && step < 0 ? 1 : 0)) % items.length;
      renderSuggest();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      if (!items.length) return; // let Tab move on
      e.preventDefault();
      if (active >= 0) {
        accept(active);
        return;
      }
      // Like a shell: as far as the candidates agree, else the first.
      const prefix = commonPrefix(items);
      if (prefix.length > pathEl.value.length) {
        setPath(prefix);
        scheduleSuggest();
      } else {
        accept(0);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0) accept(active);
      else open();
    } else if (e.key === 'Escape' && items.length) {
      // Only the list closes; the view stays.
      e.preventDefault();
      e.stopPropagation();
      asked++;
      closeSuggest();
    }
  });

  // ── open ─────────────────────────────────────────────────
  const setBusy = (b) => {
    busy = b;
    for (const el of [btn, targetEl, hostEl, pathEl]) el.disabled = b;
  };

  async function open() {
    if (busy) return;
    const dest = destination();
    if (dest.error) {
      setStatus(dest.error, 'error');
      return;
    }
    const path = pathEl.value.trim() || '~';
    clearTimeout(timer);
    asked++;
    closeSuggest();
    setBusy(true);
    setStatus(
      dest.kind === 'wsl'
        ? `${dest.label}: ${path} を開いています…（初めての時は準備に数十秒かかります）`
        : `${dest.label}: ${path} を開いています…`,
      'busy',
    );
    let opened = false;
    try {
      const res =
        dest.kind === 'wsl'
          ? await backend.wslOpen(dest.distro, path)
          : await backend.remoteOpen(dest.host, path);
      if (res?.ok) {
        opened = true;
        setStatus(`${dest.label}: ${path} を開きました`, 'ok');
        if (recent) await recent.add(dest.key, path);
      } else {
        setStatus(`${dest.label}: ${path} を開けませんでした`, 'error', res?.log || '');
      }
    } catch (e) {
      setStatus(`${dest.label}: ${e?.message || e}`, 'error');
    } finally {
      setBusy(false);
    }
    if (opened) {
      renderTargets();
      opts.onOpened?.();
    }
  }

  btn.addEventListener('click', open);
  targetEl.addEventListener('change', () => {
    chosen = true;
    preset = null;
    onTargetChange(true);
    if (targetEl.value === OTHER) hostEl.focus();
  });
  hostEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      pathEl.focus();
    }
  });

  renderTargets();
  return {
    setHosts(hosts) {
      setupHosts = hosts || [];
      renderTargets();
    },
    setCandidates(names) {
      candidates = Array.isArray(names) ? names : [];
      renderTargets();
    },
    /**
     * What `wslBridgeStatus()` says: the distros installed are destinations
     * whether WSL integration is on or not. A status without the list (after
     * a change of integration) keeps the one known.
     */
    setWsl(status) {
      const supported = status?.supported !== false && !!status;
      let distros = supported && Array.isArray(status.distros) ? [...status.distros] : null;
      if (!supported) distros = [];
      else if (!distros || !distros.length) distros = [...wslDistros];
      const integration = supported && status.distro ? status.distro : null;
      if (integration && !distros.includes(integration)) distros.push(integration);
      if (integration === wslIntegration && distros.join('\n') === wslDistros.join('\n')) return;
      wslDistros = distros;
      wslIntegration = integration;
      renderTargets();
    },
    /** The connection `conn` (from the list) as where to open next. */
    pick(conn) {
      if (busy) return;
      const dest = connectionDestination(conn);
      if (dest.kind === 'ssh' && hostError(dest.host)) return;
      const root0 = (Array.isArray(conn?.roots) ? conn.roots : []).find(
        (r) => typeof r === 'string' && r,
      );
      goTo(dest, root0 && !root0.endsWith('/') ? `${root0}/` : root0 || '~');
      setStatus('', '');
      pathEl.focus();
    },
  };
}

/**
 * A path as its folder part and its last name (which keeps a directory's
 * trailing slash): `~/a/b/` is `~/a/` + `b/`.
 */
export function splitForDisplay(path) {
  const p = String(path ?? '');
  const body = p.endsWith('/') ? p.slice(0, -1) : p;
  const cut = body.lastIndexOf('/');
  return cut < 0 ? { dir: '', name: p } : { dir: p.slice(0, cut + 1), name: p.slice(cut + 1) };
}

/** `roots` of a connection as one readable line. */
export function rootsText(roots) {
  const list = (Array.isArray(roots) ? roots : []).filter((r) => typeof r === 'string' && r);
  return list.length ? list.join('、') : '（場所は不明）';
}

/**
 * Show the connections that are up inside `root`, each with a way to end
 * it. `backend` needs remoteConnections() and remoteDisconnect(id).
 * `opts.interval` is how often the list is re-read, in ms (0: only on
 * request); `opts.onPick(conn)` is the row's 「開く」. Returns
 * `{ refresh, stop }`.
 */
export function initConnections(root, backend, opts = {}) {
  const listEl = root.querySelector('#remote-connections');
  if (!listEl) return null;
  const interval = opts.interval ?? 2000;
  let shown = null;
  let stopped = false;

  const render = (conns) => {
    const key = JSON.stringify(conns);
    if (key === shown) return; // nothing moved: keep focus and hover as they are
    shown = key;
    listEl.textContent = '';
    if (!conns.length) {
      const none = document.createElement('div');
      none.className = 'remote-connections-none';
      none.textContent = '接続中のリモートはありません';
      listEl.appendChild(none);
      return;
    }
    for (const c of conns) {
      const row = document.createElement('div');
      row.className = 'remote-connection-row';
      row.dataset.id = String(c.id);
      const host = document.createElement('span');
      host.className = 'remote-host-name';
      host.textContent = connectionLabel(c);
      const where = document.createElement('span');
      where.className = 'remote-connection-roots';
      where.textContent = rootsText(c.roots);
      where.title = where.textContent;
      const off = document.createElement('button');
      off.type = 'button';
      off.className = 'remote-disconnect';
      off.textContent = '切断';
      off.title = 'この接続を切る（タブは残ります）';
      off.addEventListener('click', async () => {
        off.disabled = true;
        try {
          await backend.remoteDisconnect(c.id);
        } catch {
          /* gone already: the refresh shows it */
        }
        await refresh();
      });
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'remote-pick';
      pick.textContent = '開く';
      pick.title = 'この接続先で別の場所を開く（上の欄に入れます）';
      pick.addEventListener('click', () => opts.onPick?.(c));
      row.append(host, where, pick, off);
      listEl.appendChild(row);
    }
  };

  async function refresh() {
    try {
      const conns = await backend.remoteConnections();
      if (!stopped) render(Array.isArray(conns) ? conns : []);
    } catch {
      /* keep what is shown */
    }
  }

  let handle = null;
  if (interval > 0) {
    handle = setInterval(() => {
      // A view that was closed stops asking.
      if (stopped || !listEl.isConnected) {
        clearInterval(handle);
        return;
      }
      refresh();
    }, interval);
  }
  refresh();
  return {
    refresh,
    stop() {
      stopped = true;
      if (handle) clearInterval(handle);
    },
  };
}
