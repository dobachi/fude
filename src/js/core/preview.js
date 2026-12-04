// preview.js - Markdown preview with markdown-it
import markdownIt from 'markdown-it';
import { convertFileSrc } from '@tauri-apps/api/core';
import { attachPanZoom } from './svg-panzoom.js';
import { highlightCode } from './code-highlight.js';
import { isLocalTauri } from '../backend.js';
import { isRemotePath, resolveRemotePath } from './remote-path.js';
import { openExternal, isExternalUrl } from './external-link.js';
import { resolveLinkTarget } from './link-target.js';
import { time, start as startTimer } from './perf-trace.js';
import { renderBlockHtml, applyBlocks } from './preview-blocks.js';
import { taskListPlugin, isTaskCheckbox } from './task-list.js';
import {
  LOCAL_SRC_ATTR,
  PLACEHOLDER_SRC,
  resolveLocalImages,
  srcToFilePath,
} from './local-image.js';
import {
  blockLineRange,
  topLevelBlockOf,
  isInsideInlineEditor,
  tableCellOf,
} from './preview-edit.js';
import { attachTableControls } from './preview-table-controls.js';
import { historyKeyAction } from './history-keys.js';
import { applySectionNumbers } from './section-numbers.js';
import { attachInsertButton } from './preview-insert.js';
import { attachScrollPastEnd, scrollToDocumentEnd } from './scroll-past-end.js';
import {
  isQuartoFile,
  applyQuartoExtensions,
  parseFrontMatter,
  renderFrontMatterHeader,
} from '../features/quarto/quarto-md.js';

// Build a URL-friendly slug from heading text. Lowercased, non-alphanumerics
// collapsed to "-". Used to give headings stable ids so internal links like
// [foo](#section) can scroll inside the preview.
function slugify(text) {
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

let md = null;
let qmdMd = null;
let currentBasePath = '';
let gPending = false;
let qmdFrontMatterHtml = '';

function ensureMd() {
  if (md) return;
  md = createMd();
  // A second instance for .qmd files, carrying the same base rules plus the
  // Quarto extensions (front matter, callouts, executable-cell display).
  qmdMd = createMd();
  applyQuartoExtensions(qmdMd, {
    onFrontMatter: (fm) => {
      qmdFrontMatterHtml = renderFrontMatterHeader(parseFrontMatter(fm));
    },
  });
}

function createMd() {
  const md = markdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: true,
  });
  md.use(taskListPlugin);

  // Custom image renderer: resolve relative paths for local files
  const defaultImageRender =
    md.renderer.rules.image ||
    function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };

  md.renderer.rules.image = function (tokens, idx, options, env, self) {
    const token = tokens[idx];
    const srcIndex = token.attrIndex('src');
    if (srcIndex >= 0) {
      const src = token.attrs[srcIndex][1];
      // Skip remote URLs, data URIs, and the asset protocol itself (already
      // converted). Absolute paths are also taken as-is so users can target
      // an absolute file by writing ![alt](/abs/path/img.png).
      const isRemote = !src || /^(https?:|data:|asset:|blob:)/i.test(src);
      if (currentBasePath && !isRemote) {
        // Treat both POSIX and Windows roots as "absolute". A leading drive
        // letter like "C:\..." is also taken as absolute.
        // markdown-it hands us a percent-encoded URL; files are named by the
        // decoded form (non-ASCII names, spaces).
        const file = srcToFilePath(src);
        // A document on a remote agent's machine: its images are there too.
        // Neither the asset protocol nor the HTTP API reaches them, so name
        // the remote file and let resolveLocalImages fetch it via the agent.
        if (isRemotePath(currentBasePath)) {
          token.attrs[srcIndex][1] = PLACEHOLDER_SRC;
          token.attrSet(LOCAL_SRC_ATTR, resolveRemotePath(currentBasePath, file));
          return defaultImageRender(tokens, idx, options, env, self);
        }
        const isAbsolute = /^(\/|\\|[A-Za-z]:[/\\])/.test(file);
        const joined = isAbsolute ? file : `${currentBasePath}/${file}`;
        // Convert any backslashes to forward slashes so the Tauri asset
        // protocol gets a clean URL path on Windows too.
        const abs = joined.replace(/\\/g, '/');
        // convertFileSrc picks the correct platform URL: asset://localhost/...
        // on Linux/macOS, https://asset.localhost/... on Windows. Requires
        // app.security.assetProtocol.enable = true in tauri.conf.json.
        if (isLocalTauri()) {
          token.attrs[srcIndex][1] = convertFileSrc(abs);
        } else {
          // Browser mode: there is no asset protocol, and an <img> cannot send
          // the auth header, so a bare path would only 404. Render a
          // placeholder that names the file; resolveLocalImages (run after
          // every render) fetches it through the API and swaps it in.
          token.attrs[srcIndex][1] = PLACEHOLDER_SRC;
          token.attrSet(LOCAL_SRC_ATTR, abs);
        }
      }
    }
    return defaultImageRender(tokens, idx, options, env, self);
  };

  // Tag block-level elements with their source line for scroll sync.
  md.core.ruler.push('source_line', (state) => {
    for (const token of state.tokens) {
      if (!token.map) continue;
      if (
        token.type.endsWith('_open') ||
        token.type === 'code_block' ||
        token.type === 'fence' ||
        token.type === 'hr' ||
        token.type === 'html_block'
      ) {
        token.attrSet('data-source-line', String(token.map[0] + 1)); // 1-based
      }
    }
  });

  // The default fence/code_block renderers ignore token attrs on the
  // outer <pre>; override so data-source-line lands on the scrollable element.
  const renderFenceLike = (tokens, idx, _options, _env, _slf) => {
    const token = tokens[idx];
    const line = token.attrGet('data-source-line');
    const codeAttrs = token.tag === 'code' ? '' : '';
    let body;
    if (token.type === 'fence') {
      const langClass = token.info
        ? ` class="language-${escapeHtml(token.info.trim().split(/\s+/)[0])}"`
        : '';
      body = `<code${langClass}>${escapeHtml(token.content)}</code>`;
    } else {
      body = `<code${codeAttrs}>${escapeHtml(token.content)}</code>`;
    }
    return `<pre data-source-line="${line || ''}">${body}</pre>\n`;
  };
  md.renderer.rules.fence = renderFenceLike;
  md.renderer.rules.code_block = renderFenceLike;

  // Auto-id headings (h1..h6) using a slug of their text. Lets internal
  // anchor links like [back to top](#title) scroll inside the preview, and
  // keeps the Tauri webview from navigating to tauri.localhost/#... when
  // the click handler scrolls in-page.
  const seenIds = new WeakMap();
  md.renderer.rules.heading_open = function (tokens, idx, options, env, self) {
    // Respect an explicit id from Pandoc/Quarto attrs ({#sec-intro}); only
    // auto-generate a slug id when the heading doesn't already have one.
    const inline = tokens[idx + 1];
    const text = inline && inline.type === 'inline' ? inline.content : '';
    let slug = slugify(text);
    if (slug && !tokens[idx].attrGet('id')) {
      // Disambiguate duplicates per render env so repeated headings still
      // get unique ids ("foo", "foo-2", "foo-3", ...).
      const counts = seenIds.get(env) || new Map();
      const n = (counts.get(slug) || 0) + 1;
      counts.set(slug, n);
      seenIds.set(env, counts);
      if (n > 1) slug = `${slug}-${n}`;
      tokens[idx].attrSet('id', slug);
    }
    return self.renderToken(tokens, idx, options);
  };

  return md;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function handlePreviewKeys(e) {
  const container = e.currentTarget;
  if (!container) return;
  // Keys typed into an inline block editor are text, not preview navigation.
  if (isInsideInlineEditor(e.target)) return;

  const scrollAmount = 60;
  const pageAmount = container.clientHeight * 0.8;

  switch (e.key) {
    case 'j':
      container.scrollTop += scrollAmount;
      e.preventDefault();
      break;
    case 'k':
      container.scrollTop -= scrollAmount;
      e.preventDefault();
      break;
    case 'd':
      container.scrollTop += pageAmount;
      e.preventDefault();
      break;
    case 'u':
      container.scrollTop -= pageAmount;
      e.preventDefault();
      break;
    case 'PageDown':
    case ' ':
      container.scrollTop += pageAmount;
      e.preventDefault();
      break;
    case 'PageUp':
      container.scrollTop -= pageAmount;
      e.preventDefault();
      break;
    case 'g':
      if (gPending) {
        container.scrollTop = 0;
        gPending = false;
        e.preventDefault();
      } else {
        gPending = true;
        setTimeout(() => {
          gPending = false;
        }, 500);
      }
      break;
    case 'G':
    case 'End':
      // The end of the document, not the bottom of the space below it.
      scrollToDocumentEnd(container);
      e.preventDefault();
      break;
  }
}

/**
 * Given a clicked preview element, walk up to the nearest ancestor carrying a
 * `data-source-line` attribute and return its 1-based source line number.
 * Returns null when there is no such ancestor or the attribute is not a number.
 * @param {Element|null} el
 * @returns {number|null}
 */
/**
 * Base path of the document rendered into a container. Recorded per container
 * at render time so panes showing different files resolve their own links;
 * falls back to the module-level path for callers that never rendered.
 */
function basePathOf(container) {
  return (container && container.dataset && container.dataset.basePath) || currentBasePath;
}

/**
 * CSS.escape with a fallback for environments that lack it (jsdom). The
 * fallback escapes every character outside the identifier-safe set, which is
 * enough for the heading slugs and hand-written ids we look up.
 */
function cssEscape(id) {
  if (typeof CSS !== 'undefined' && CSS && typeof CSS.escape === 'function') return CSS.escape(id);
  return String(id).replace(/[^\p{L}\p{N}_-]/gu, (ch) => `\\${ch}`);
}

/**
 * Scroll a preview container to the element matching an anchor id.
 * @returns {boolean} true when a matching element was found.
 */
export function scrollToAnchor(container, id) {
  if (!container || !id) return false;
  // Prefer a strict id match; escaping guards ids with punctuation.
  const esc = cssEscape(id);
  const target = container.querySelector(`#${esc}`) || container.querySelector(`[name="${esc}"]`);
  if (!target) return false;
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return true;
}

export function sourceLineFromElement(el) {
  const node = el && el.closest ? el.closest('[data-source-line]') : null;
  if (!node) return null;
  const line = parseInt(node.getAttribute('data-source-line'), 10);
  return Number.isFinite(line) ? line : null;
}

/**
 * Initialise a preview container (vim-like key navigation).
 * Can be called multiple times for different containers (one per pane).
 * @param {HTMLElement} container
 * @param {{
 *   onSourceJump?: (line: number, container: HTMLElement) => void,
 *   onFileLink?: (target: {path: string, hash: string}, container: HTMLElement) => void,
 *   onTaskToggle?: (line: number, wasChecked: boolean, container: HTMLElement) => void,
 *   onBlockEdit?: (req: {line: number, blockEl: HTMLElement, word: string,
 *     container: HTMLElement,
 *     cell: {cellEl: HTMLElement, row: number, col: number} | null}) => void,
 *   onBlockInsert?: (req: {container: HTMLElement, prevEl: Element|null,
 *     nextEl: Element|null}) => void,
 *   onTableOp?: (req: {container: HTMLElement, line: number, op: string,
 *     row: number, col: number}) => void,
 *   onHistory?: (action: 'undo'|'redo', container: HTMLElement) => void,
 * }} [opts]
 */
export function initPreview(container, opts = {}) {
  ensureMd();
  container.setAttribute('tabindex', '0');
  container.addEventListener('keydown', handlePreviewKeys);

  // Undo / redo with the preview focused: the preview's edits live in the
  // pane's source editor, so its history is the one to step through. Keys in
  // an open inline editor belong to that editor's own history.
  container.addEventListener('keydown', (e) => {
    if (!opts.onHistory || isInsideInlineEditor(e.target)) return;
    const action = historyKeyAction(e);
    if (!action) return;
    e.preventDefault();
    opts.onHistory(action, container);
  });
  attachScrollPastEnd(container);

  // "+" in the left margin = write a new block here (see preview-insert.js).
  if (opts.onBlockInsert) attachInsertButton(container, opts.onBlockInsert);

  // "+" on a table's bottom / right edge = add a row / column at the end.
  if (opts.onTableOp) attachTableControls(container, opts.onTableOp);

  // Double-click = edit here. The top-level block under the pointer is handed
  // to the app, which swaps it for an inline editor on its source (see
  // preview-edit.js). Checkboxes and links already acted on the first click.
  container.addEventListener('dblclick', (e) => {
    if (!opts.onBlockEdit) return;
    if (isInsideInlineEditor(e.target)) return;
    if (isTaskCheckbox(e.target)) return;
    if (e.target.closest && e.target.closest('a[href]')) return;
    const blockEl = topLevelBlockOf(container, e.target);
    if (!blockEl) return;
    const line = sourceLineFromElement(blockEl);
    if (line === null) return;
    // The two clicks leave a word selected. Take it as a hint for where to put
    // the caret, then clear it so it doesn't linger.
    const sel = window.getSelection && window.getSelection();
    const word = sel ? String(sel) : '';
    if (sel) sel.removeAllRanges();
    // Inside a top-level table, the unit of editing is the cell.
    const cell = tableCellOf(blockEl, e.target);
    opts.onBlockEdit({ line, blockEl, word, container, cell });
  });

  // Intercept ALL link clicks inside the preview. Without this the Tauri
  // webview will navigate itself away (e.g. an internal anchor like
  // [foo](#R1) bounces the URL to tauri.localhost/#R1 and unloads the app).
  //
  //   http/https/mailto → OS default browser
  //   #anchor           → scroll inside the preview to the matching id
  //   local file path   → hand to onFileLink so the app opens it in a tab
  //   anything else     → no-op
  container.addEventListener('click', (e) => {
    if (isInsideInlineEditor(e.target)) return;

    // Task checkbox: never let the browser flip it on its own — the box must
    // only change by way of the source, or preview and source would disagree.
    // The `checked` attribute is what was rendered; the property has already
    // been toggled by the time the click handler runs.
    if (isTaskCheckbox(e.target)) {
      e.preventDefault();
      // Only the first click of a double-click toggles, so a double-click
      // means the same "one change" it would anywhere else.
      if (e.detail > 1) return;
      const line = sourceLineFromElement(e.target);
      if (line !== null && opts.onTaskToggle) {
        opts.onTaskToggle(line, e.target.hasAttribute('checked'), container);
      }
      return;
    }

    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) {
      // Ctrl/Cmd+click on a block jumps to its line in the source editor.
      if ((e.ctrlKey || e.metaKey) && opts.onSourceJump) {
        const line = sourceLineFromElement(e.target);
        if (line !== null) {
          e.preventDefault();
          opts.onSourceJump(line, container);
        }
      }
      return;
    }
    const href = a.getAttribute('href');
    if (!href) return;
    e.preventDefault();

    if (isExternalUrl(href)) {
      openExternal(href);
      return;
    }
    if (href.startsWith('#')) {
      scrollToAnchor(container, decodeURIComponent(href.slice(1)));
      return;
    }
    // Relative/absolute file path: resolve against the document's directory
    // and let the app open it (GitHub-style browsing between files).
    const target = resolveLinkTarget(href, basePathOf(container));
    if (target && opts.onFileLink) opts.onFileLink(target, container);
  });
}

/**
 * Render markdown into a specific container.
 * @param {string} text
 * @param {string} basePath
 * @param {HTMLElement} [container] - target container. If omitted, does nothing.
 */
export function renderMarkdown(text, basePath = '', container = null) {
  ensureMd();
  if (!container) return;
  currentBasePath = basePath;
  container.dataset.basePath = basePath || '';
  const htmlList = time('preview:markdown-parse', () => renderBlockHtml(md, text, {}));
  updatePreviewDom(container, md, basePath, htmlList);
}

/**
 * Render a Quarto (.qmd) document: same as renderMarkdown but with the Quarto
 * extensions, and the parsed front-matter title block prepended to the body.
 */
export function renderQuartoMarkdown(text, basePath = '', container = null) {
  ensureMd();
  if (!container) return;
  currentBasePath = basePath;
  container.dataset.basePath = basePath || '';
  qmdFrontMatterHtml = ''; // reset; set by the front-matter callback during parse
  const body = time('preview:markdown-parse', () => renderBlockHtml(qmdMd, text, {}));
  // The front-matter header is produced during the parse above, so it is known
  // by now. It rides along as a synthetic leading block: it changes only when
  // the front matter does, and then only that block is rebuilt.
  const htmlList = qmdFrontMatterHtml ? [qmdFrontMatterHtml, ...body] : body;
  updatePreviewDom(container, qmdMd, basePath, htmlList);
}

// container -> { md, basePath, blocks }. WeakMap so a closed pane's state goes
// away with its element.
const blockState = new WeakMap();

/**
 * Install `htmlList` into the container, rebuilding only the blocks that
 * changed since the last call.
 *
 * A different markdown-it instance (Markdown vs Quarto) or a different base
 * path means the previous HTML is not comparable — image URLs are resolved
 * against the base path — so those force a full rebuild.
 */
function updatePreviewDom(container, mdInstance, basePath, htmlList) {
  const prev = blockState.get(container);
  const reusable = prev && prev.md === mdInstance && prev.basePath === basePath;
  const result = time('preview:dom-update', () =>
    applyBlocks(container, reusable ? prev.blocks : null, htmlList),
  );
  blockState.set(container, { md: mdInstance, basePath, blocks: result.blocks });
  // Recomputed over the whole document every time: a heading added or removed
  // anywhere renumbers everything after it, and reused blocks would otherwise
  // keep their stale numbers.
  applySectionNumbers(container, sectionNumbersEnabled);
  return result;
}

// ── Section numbers ────────────────────────────────────────

let sectionNumbersEnabled = false;

/** Turn automatic heading numbers in the preview on or off. */
export function setSectionNumbersEnabled(enabled) {
  sectionNumbersEnabled = !!enabled;
}

/**
 * Forget a container's block state, so the next render rebuilds everything.
 *
 * Needed when something other than the document text changes what a block
 * should look like — enabling the PlantUML/Mermaid/highlight extensions, or a
 * theme switch. The HTML is identical in those cases, so an incremental update
 * would correctly conclude there is nothing to do and the change would never
 * appear.
 */
export function invalidatePreviewBlocks(container) {
  if (container) blockState.delete(container);
}

// ── PlantUML extension hook ────────────────────────────────

let plantumlEnabled = false;

/** Toggle PlantUML diagram rendering in the preview (set from config). */
export function setPlantumlEnabled(enabled) {
  plantumlEnabled = !!enabled;
}

// ── Mermaid extension hook ─────────────────────────────────

let mermaidEnabled = false;

/** Toggle Mermaid diagram rendering in the preview (set from config). */
export function setMermaidEnabled(enabled) {
  mermaidEnabled = !!enabled;
}

// ── Code syntax highlighting hook ──────────────────────────

let codeHighlightEnabled = false;

/** Toggle code-block syntax highlighting in the preview (set from config). */
export function setCodeHighlightEnabled(enabled) {
  codeHighlightEnabled = !!enabled;
}

// File extensions whose entire contents are a single PlantUML diagram.
const PLANTUML_EXTS = ['puml', 'plantuml', 'uml', 'iuml', 'pu', 'wsd'];

/** True if `path` is a standalone PlantUML file (rendered whole as one diagram). */
export function isPlantumlFile(path) {
  if (!path) return false;
  const dot = path.lastIndexOf('.');
  if (dot < 0) return false;
  return PLANTUML_EXTS.includes(path.slice(dot + 1).toLowerCase());
}

// File extensions whose entire contents are a single Mermaid diagram.
const MERMAID_EXTS = ['mmd', 'mermaid'];

/** True if `path` is a standalone Mermaid file (rendered whole as one diagram). */
export function isMermaidFile(path) {
  if (!path) return false;
  const dot = path.lastIndexOf('.');
  if (dot < 0) return false;
  return MERMAID_EXTS.includes(path.slice(dot + 1).toLowerCase());
}

/** Render an entire document as a single Mermaid diagram into `container`. */
function renderMermaidDocument(content, container) {
  container.innerHTML = '';
  const holder = document.createElement('div');
  holder.className = 'mermaid-diagram';
  holder.setAttribute('data-source-line', '1');
  holder.textContent = '⏳ Mermaid…';
  container.appendChild(holder);

  return import('../features/mermaid/adapter.js')
    .then((adapter) => adapter.renderMermaid(content))
    .then((svg) => {
      if (!holder.isConnected) return;
      holder.innerHTML = svg;
      attachPanZoom(holder);
    })
    .catch((err) => {
      if (!holder.isConnected) return;
      holder.classList.add('mermaid-error');
      holder.textContent = `Mermaid error: ${err.message}`;
    });
}

/** Render an entire document as a single PlantUML diagram into `container`. */
function renderPlantumlDocument(content, container, baseDir) {
  container.innerHTML = '';
  const holder = document.createElement('div');
  holder.className = 'puml-diagram';
  holder.setAttribute('data-source-line', '1');
  holder.textContent = '⏳ PlantUML…';
  container.appendChild(holder);

  return import('../features/plantuml/adapter.js')
    .then((adapter) => adapter.renderPlantUML(content, baseDir))
    .then((svg) => {
      if (!holder.isConnected) return;
      holder.innerHTML = svg;
      attachPanZoom(holder);
    })
    .catch((err) => {
      if (!holder.isConnected) return;
      holder.classList.add('puml-error');
      holder.textContent = `PlantUML error: ${err.message}`;
    });
}

/** True if `path` is drawn as one diagram rather than rendered block by block. */
function isWholeFileDiagram(path) {
  return (plantumlEnabled && isPlantumlFile(path)) || (mermaidEnabled && isMermaidFile(path));
}

/**
 * Source line range (1-based, inclusive) of the preview block starting on
 * `line`, parsed the same way the preview renders `filePath`. Null when the
 * document is not rendered block by block (a whole-file diagram) or no block
 * starts there.
 * @param {string} content
 * @param {number} line
 * @param {string} [filePath]
 * @returns {{from: number, to: number} | null}
 */
export function previewBlockRange(content, line, filePath) {
  ensureMd();
  if (isWholeFileDiagram(filePath)) return null;
  return blockLineRange(isQuartoFile(filePath) ? qmdMd : md, content, line);
}

/**
 * Render a document into the preview, choosing the right renderer: a standalone
 * PlantUML file (when the extension is enabled) is drawn as a single diagram;
 * a Quarto (.qmd) file gets the Quarto extensions; everything else is plain
 * Markdown (with ```plantuml fences enhanced afterwards).
 * @param {string} content
 * @param {string} basePath
 * @param {HTMLElement} container
 * @param {string} [filePath]
 */
/**
 * Render a document into `container`. Returns a Promise that resolves once the
 * asynchronous enhancement passes (diagrams → SVG, syntax highlight) have fully
 * completed, so callers that need a finished snapshot (e.g. printing) can
 * `await` it. Live callers may ignore the return value; enhancement still runs
 * in the background exactly as before.
 * @returns {Promise<void>|undefined}
 */
export function renderPreview(content, basePath, container, filePath) {
  if (!container) return;
  // Read by the preview's "+" button: no blocks, so nothing to write between.
  if (isWholeFileDiagram(filePath)) container.dataset.wholeFile = 'true';
  else delete container.dataset.wholeFile;
  if (plantumlEnabled && isPlantumlFile(filePath)) {
    return renderPlantumlDocument(content, container, basePath);
  }
  if (mermaidEnabled && isMermaidFile(filePath)) {
    return renderMermaidDocument(content, container);
  }
  if (isQuartoFile(filePath)) {
    renderQuartoMarkdown(content, basePath, container);
  } else {
    renderMarkdown(content, basePath, container);
  }
  return enhancePreview(container);
}

/**
 * Post-render passes over freshly rendered Markdown: render PlantUML diagrams
 * and syntax-highlight code blocks. Each sub-pass is a no-op unless its feature
 * is enabled.
 * @param {HTMLElement} container
 */
export async function enhancePreview(container) {
  if (!container) return;
  // Diagrams first: they replace their <pre> with an SVG, so those blocks are
  // gone before the syntax-highlight pass scans the remaining code blocks.
  //
  // These re-run in full on every render because innerHTML replacement wipes
  // the dataset guards that would otherwise let them skip finished blocks, so
  // they are prime suspects on diagram- or code-heavy documents.
  //
  // Each pass times ITSELF rather than being wrapped here. Wrapping meant the
  // clock stopped only after the caller's remaining synchronous work, which
  // charged a PlantUML pass with no diagrams to draw with the caller's forced
  // layout — 95 ms of someone else's cost. See perf-trace's `start`.
  await renderPlantumlBlocks(container);
  await renderMermaidBlocks(container);
  await highlightCodeBlocks(container);
  // Images that need fetching: browser mode's local ones and, on the desktop,
  // those of a remote tab (a local desktop tab marks nothing).
  await resolveLocalImages(container);
}

/**
 * Post-render pass: syntax-highlight fenced code blocks in place by reusing
 * the bundled CodeMirror language parsers. No-op unless enabled. Unknown
 * languages (or parse failures) leave the plain-text block untouched.
 * @param {HTMLElement} container
 */
async function highlightCodeBlocks(container) {
  // Timed from inside so an early return is charged nothing; see enhancePreview.
  const done = startTimer('preview:highlight');
  try {
    if (!codeHighlightEnabled || !container) return;
    const codes = container.querySelectorAll('pre > code[class*="language-"]');
    await Promise.all(
      Array.from(codes).map(async (code) => {
        if (code.dataset.hlHandled) return;
        const cls = Array.from(code.classList).find((c) => c.startsWith('language-'));
        if (!cls) return;
        const lang = cls.slice('language-'.length);
        // PlantUML/Mermaid fences are handled by their own renderer (or left
        // plain when that extension is off); never syntax-highlight them.
        if (lang === 'plantuml' || lang === 'puml' || lang === 'mermaid') return;
        code.dataset.hlHandled = '1';
        const html = await highlightCode(code.textContent || '', lang);
        // Re-check connectivity: preview may have re-rendered while awaiting.
        if (html != null && code.isConnected) code.innerHTML = html;
      }),
    );
  } finally {
    done();
  }
}

/**
 * Post-render pass: replace ```plantuml / ```puml code blocks with rendered
 * SVG. No-op unless the extension is enabled. The heavy engine adapter is
 * imported lazily and only when a diagram is actually present.
 * @param {HTMLElement} container
 */
async function renderPlantumlBlocks(container) {
  if (!plantumlEnabled || !container) return;
  const codes = container.querySelectorAll(
    'pre > code.language-plantuml, pre > code.language-puml',
  );
  if (!codes.length) return;

  let adapter;
  try {
    adapter = await import('../features/plantuml/adapter.js');
  } catch (e) {
    console.error('Failed to load PlantUML adapter:', e);
    return;
  }

  // The clock starts AFTER the dynamic import. Any `await` before this point
  // yields to the microtask queue, so the caller's remaining synchronous work
  // (its forced layout) would land in our number — which is how this pass read
  // 149 ms while doing nothing but rethrowing.
  const done = startTimer('preview:plantuml');
  try {
    const jobs = [];
    codes.forEach((code) => {
      const pre = code.parentElement;
      if (!pre || pre.dataset.pumlHandled) return;
      pre.dataset.pumlHandled = '1';

      const text = code.textContent || '';
      const line = pre.getAttribute('data-source-line') || '';
      const holder = document.createElement('div');
      holder.className = 'puml-diagram';
      if (line) holder.setAttribute('data-source-line', line);
      holder.textContent = '⏳ PlantUML…';
      pre.replaceWith(holder);

      jobs.push(
        adapter
          .renderPlantUML(text, currentBasePath)
          .then((svg) => {
            if (!holder.isConnected) return;
            holder.innerHTML = svg;
            attachPanZoom(holder);
          })
          .catch((err) => {
            if (!holder.isConnected) return;
            holder.classList.add('puml-error');
            holder.textContent = `PlantUML error: ${err.message}`;
          }),
      );
    });
    // See renderMermaidBlocks: await so an awaiting caller gets finished SVG.
    await Promise.all(jobs);
  } finally {
    done();
  }
}

/**
 * Post-render pass: replace ```mermaid code blocks with rendered SVG. No-op
 * unless the extension is enabled. The engine adapter is imported lazily and
 * only when a diagram is actually present.
 * @param {HTMLElement} container
 */
async function renderMermaidBlocks(container) {
  if (!mermaidEnabled || !container) return;
  const codes = container.querySelectorAll('pre > code.language-mermaid');
  if (!codes.length) return;

  let adapter;
  try {
    adapter = await import('../features/mermaid/adapter.js');
  } catch (e) {
    console.error('Failed to load Mermaid adapter:', e);
    return;
  }

  // See renderPlantumlBlocks: the clock starts after the dynamic import so the
  // caller's synchronous tail is not charged to this pass.
  const done = startTimer('preview:mermaid');
  try {
    const jobs = [];
    codes.forEach((code) => {
      const pre = code.parentElement;
      if (!pre || pre.dataset.mermaidHandled) return;
      pre.dataset.mermaidHandled = '1';

      const text = code.textContent || '';
      const line = pre.getAttribute('data-source-line') || '';
      const holder = document.createElement('div');
      holder.className = 'mermaid-diagram';
      if (line) holder.setAttribute('data-source-line', line);
      holder.textContent = '⏳ Mermaid…';
      pre.replaceWith(holder);

      jobs.push(
        adapter
          .renderMermaid(text)
          .then((svg) => {
            if (!holder.isConnected) return;
            holder.innerHTML = svg;
            attachPanZoom(holder);
          })
          .catch((err) => {
            if (!holder.isConnected) return;
            holder.classList.add('mermaid-error');
            holder.textContent = `Mermaid error: ${err.message}`;
          }),
      );
    });
    // Await SVG resolution so callers that await the render (e.g. printing) get a
    // fully-rendered snapshot. Live callers fire this unawaited, so the preview
    // UI still shows placeholders immediately and fills in progressively.
    await Promise.all(jobs);
  } finally {
    done();
  }
}

export function setTheme(_theme) {
  // Theme is handled via CSS data-theme attribute
}

export function setBasePath(path) {
  currentBasePath = path;
}

/**
 * Build a function returning an element's top in the container's scroll-content
 * coordinate space (0 = very top of content), consistent for ALL elements.
 *
 * We can't use `el.offsetTop`: it is measured from the element's offsetParent,
 * which for table rows is the <table> (and for other nested block elements can
 * be any positioned ancestor). Mixing those origins with the container's
 * scrollTop is what makes editor⇄preview sync drift around tables. A
 * getBoundingClientRect delta is origin-consistent regardless of nesting.
 * @param {HTMLElement} container
 * @param {number} scrollTop current container.scrollTop (passed so callers can
 *   read it once before mutating it)
 */
function makeTopWithin(container, scrollTop) {
  const containerTop = container.getBoundingClientRect().top;
  return (el) => el.getBoundingClientRect().top - containerTop + scrollTop;
}

/**
 * Inverse of syncPreviewToLine: given the current preview scroll position,
 * return the corresponding source line (fractional, 1-based) or null if
 * the preview has no tagged elements.
 * @param {HTMLElement} container
 * @returns {number|null}
 */
export function getLineFromPreview(container) {
  if (!container) return null;
  const elements = container.querySelectorAll('[data-source-line]');
  if (elements.length === 0) return null;

  const scrollTop = container.scrollTop;
  const topOf = makeTopWithin(container, scrollTop);
  let prev = null;
  let prevTop = 0;
  let next = null;
  let nextTop = 0;
  for (const el of elements) {
    const t = topOf(el);
    if (t <= scrollTop) {
      prev = el;
      prevTop = t;
    } else {
      next = el;
      nextTop = t;
      break;
    }
  }

  if (!prev) return parseFloat(elements[0].dataset.sourceLine);
  const prevLine = parseInt(prev.dataset.sourceLine, 10);
  if (!next) return prevLine;

  const nextLine = parseInt(next.dataset.sourceLine, 10);
  const span = nextTop - prevTop;
  if (span <= 0) return prevLine;
  const ratio = (scrollTop - prevTop) / span;
  return prevLine + (nextLine - prevLine) * ratio;
}

/**
 * Scroll preview to the position corresponding to a source line in the editor.
 * Uses data-source-line attributes added during rendering.
 * @param {HTMLElement} container preview container
 * @param {number} line 1-based source line (may be fractional for sub-line position)
 */
export function syncPreviewToLine(container, line) {
  if (!container) return;
  const elements = container.querySelectorAll('[data-source-line]');
  if (elements.length === 0) return;

  const topOf = makeTopWithin(container, container.scrollTop);
  let prev = null;
  let prevTop = 0;
  let next = null;
  let nextTop = 0;
  for (const el of elements) {
    const elLine = parseInt(el.dataset.sourceLine, 10);
    if (elLine <= line) {
      prev = el;
      prevTop = topOf(el);
    } else {
      next = el;
      nextTop = topOf(el);
      break;
    }
  }

  let target;
  if (!prev) {
    // Above the first tagged element
    target = 0;
  } else if (!next) {
    // Past the last tagged element — interpolate to bottom
    const prevLine = parseInt(prev.dataset.sourceLine, 10);
    const remaining = Math.max(0, line - prevLine);
    const remainingHeight = container.scrollHeight - prevTop;
    // Heuristic: assume 1 line ≈ 24px in the remaining region
    target = prevTop + Math.min(remaining * 24, remainingHeight);
  } else {
    const prevLine = parseInt(prev.dataset.sourceLine, 10);
    const nextLine = parseInt(next.dataset.sourceLine, 10);
    const ratio = (line - prevLine) / (nextLine - prevLine);
    target = prevTop + (nextTop - prevTop) * ratio;
  }

  container.scrollTop = target;
}
