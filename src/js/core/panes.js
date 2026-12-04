// panes.js - Split pane management (VS Code-like)
// Each pane owns its own EditorView, preview container, file state, etc.

import { createEditor, setTheme, setContent, getContent } from './editor.js';
import { initPreview } from './preview.js';
import { emptyStateHtml } from './empty-state.js';

/**
 * @typedef {Object} Pane
 * @property {string} id
 * @property {HTMLElement} element       - the .pane div
 * @property {HTMLElement} editorContainer
 * @property {HTMLElement} previewContainer
 * @property {import('@codemirror/view').EditorView|null} editorView
 * @property {string|null} filePath
 * @property {string} content
 * @property {boolean} dirty
 * @property {string|null} viewMode  - this pane's own editor/split/preview mode
 */

/** @type {Pane[]} */
let panes = [];
let activePaneId = null;

// Callbacks set by app.js
let onChangeCallback = null; // (pane, newContent) => void
let onScrollCallback = null; // (pane, info) => void
let onPreviewScrollCallback = null; // (pane) => void
let onSelectionChangeCallback = null; // (selectedText, pane) => void
let onEditorCreatedCallback = null; // (pane) => void — invoked after createEditorInPane
let onSourceJumpCallback = null; // (line, previewContainer) => void — preview Ctrl+click
let onFileLinkCallback = null; // (target, previewContainer) => void — preview file link click
let onActivePaneChangeCallback = null; // (pane) => void — active pane switched or panes changed
let onHistoryCallback = null; // (action, previewContainer) => void — undo/redo in the preview
let onTaskToggleCallback = null; // (line, wasChecked, previewContainer) => void — preview checkbox
let onBlockEditCallback = null; // ({line, blockEl, word, container}) => void — preview dblclick
let onTableOpCallback = null; // ({container, line, op, row, col}) => void — preview table edge "+"
let onBlockInsertCallback = null; // ({container, prevEl, nextEl}) => void — preview "+" button

export function setCallbacks({
  onChange,
  onScroll,
  onPreviewScroll,
  onSelectionChange,
  onEditorCreated,
  onSourceJump,
  onFileLink,
  onTaskToggle,
  onBlockEdit,
  onBlockInsert,
  onTableOp,
  onHistory,
  onActivePaneChange,
}) {
  onChangeCallback = onChange;
  onScrollCallback = onScroll;
  onPreviewScrollCallback = onPreviewScroll;
  onSelectionChangeCallback = onSelectionChange;
  onEditorCreatedCallback = onEditorCreated;
  onSourceJumpCallback = onSourceJump;
  onFileLinkCallback = onFileLink;
  onTaskToggleCallback = onTaskToggle;
  onBlockEditCallback = onBlockEdit;
  onBlockInsertCallback = onBlockInsert;
  onTableOpCallback = onTableOp || null;
  onHistoryCallback = onHistory || null;
  onActivePaneChangeCallback = onActivePaneChange;
}

// Preview-init options shared by every pane so the preview's click actions work in
// split panes too (not just the default pane initialised by app.js).
function previewInitOpts() {
  return {
    onSourceJump: (line, container) => {
      if (onSourceJumpCallback) onSourceJumpCallback(line, container);
    },
    onFileLink: (target, container) => {
      if (onFileLinkCallback) onFileLinkCallback(target, container);
    },
    onTaskToggle: (line, wasChecked, container) => {
      if (onTaskToggleCallback) onTaskToggleCallback(line, wasChecked, container);
    },
    onBlockEdit: (req) => {
      if (onBlockEditCallback) onBlockEditCallback(req);
    },
    onBlockInsert: (req) => {
      if (onBlockInsertCallback) onBlockInsertCallback(req);
    },
    onTableOp: (req) => {
      if (onTableOpCallback) onTableOpCallback(req);
    },
    onHistory: (action, container) => {
      if (onHistoryCallback) onHistoryCallback(action, container);
    },
  };
}

function attachPreviewScrollListener(pane) {
  if (!pane.previewContainer) return;
  pane.previewContainer.addEventListener('scroll', () => {
    if (onPreviewScrollCallback) onPreviewScrollCallback(pane);
  });
}

// ── Initialisation ────────────────────────────────────────

export function initPanes() {
  const el = document.querySelector('.pane[data-pane-id="default"]');
  if (!el) return;

  const pane = makePaneObject('default', el);
  panes = [pane];
  activePaneId = 'default';
  attachPreviewScrollListener(pane);

  // Click-to-focus for default pane
  el.addEventListener('mousedown', () => {
    setActivePaneById('default');
  });

  updatePaneStyles();
}

function makePaneObject(id, element) {
  return {
    id,
    element,
    editorContainer: element.querySelector('.editor-pane'),
    previewContainer: element.querySelector('.preview-pane'),
    editorView: null,
    filePath: null,
    content: '',
    dirty: false,
    viewMode: null,
  };
}

// ── Getters ───────────────────────────────────────────────

export function getActivePane() {
  return panes.find((p) => p.id === activePaneId) || panes[0] || null;
}

export function getAllPanes() {
  return [...panes];
}

/** Find the pane whose preview container is `container` (or null). */
export function getPaneByPreviewContainer(container) {
  return panes.find((p) => p.previewContainer === container) || null;
}

export function getPaneCount() {
  return panes.length;
}

export function getActivePaneEditorContainer() {
  const pane = getActivePane();
  return pane ? pane.editorContainer : null;
}

export function getActivePanePreviewContainer() {
  const pane = getActivePane();
  return pane ? pane.previewContainer : null;
}

// ── Active-pane editor convenience ────────────────────────

/** Return the EditorView of the active pane (or null). */
export function getActivePaneView() {
  const pane = getActivePane();
  return pane ? pane.editorView : null;
}

// ── Splitting ─────────────────────────────────────────────

export function splitVertical() {
  return doSplit('split-vertical');
}

export function splitHorizontal() {
  return doSplit('split-horizontal');
}

function doSplit(cssClass) {
  const workspace = document.getElementById('workspace');
  if (!workspace) return null;

  // Set split direction
  workspace.classList.remove('split-vertical', 'split-horizontal');
  workspace.classList.add(cssClass);

  const source = getActivePane();

  // Create resize handle
  const isVertical = cssClass === 'split-vertical';
  const handle = document.createElement('div');
  handle.className = `pane-resize-handle ${isVertical ? 'vertical' : 'horizontal'}`;
  workspace.appendChild(handle);

  // Create DOM
  const paneId = `pane-${Date.now()}`;
  const el = document.createElement('div');
  el.className = 'pane view-split';
  el.dataset.paneId = paneId;
  el.innerHTML =
    '<div class="editor-pane"></div>' +
    '<div class="editor-preview-resizer" role="separator" aria-orientation="vertical" aria-label="Resize editor / preview"></div>' +
    '<div class="preview-pane"></div>';
  workspace.appendChild(el);

  // Drag resize
  initResizeHandle(handle, workspace, isVertical);

  // Click-to-focus
  el.addEventListener('mousedown', () => {
    setActivePaneById(paneId);
  });

  const pane = makePaneObject(paneId, el);

  // Init preview for the new pane
  initPreview(pane.previewContainer, previewInitOpts());

  // Start in the layout the source pane had; from here on it is independent.
  if (source) pane.viewMode = source.viewMode;

  // Copy file from source pane
  if (source && source.editorView) {
    pane.filePath = source.filePath;
    pane.content = source.content;
    pane.dirty = source.dirty;
    createEditorInPane(pane, pane.content);
  }

  panes.push(pane);
  attachPreviewScrollListener(pane);
  setActivePaneById(paneId);

  return pane;
}

// ── Creating an editor inside a pane ──────────────────────

export function createEditorInPane(pane, content, opts = {}) {
  // Destroy old view if exists
  if (pane.editorView) {
    pane.editorView.destroy();
    pane.editorView = null;
  }

  pane.content = content;

  // Default the language-selection path to the pane's current file when the
  // caller doesn't pass one explicitly (e.g. split-pane copy).
  const editorOpts = { ...opts, filePath: opts.filePath ?? pane.filePath };

  const view = createEditor(
    pane.editorContainer,
    content,
    (newContent) => {
      pane.content = newContent;
      // Sync same file across other panes
      if (pane.filePath) {
        for (const other of panes) {
          if (other.id !== pane.id && other.filePath === pane.filePath && other.editorView) {
            const otherContent = getContent(other.editorView);
            if (otherContent !== newContent) {
              setContent(other.editorView, newContent);
              other.content = newContent;
            }
          }
        }
      }
      if (onChangeCallback) onChangeCallback(pane, newContent);
    },
    (info) => {
      if (onScrollCallback) onScrollCallback(pane, info);
    },
    (selectedText) => {
      if (onSelectionChangeCallback) onSelectionChangeCallback(selectedText, pane);
    },
    editorOpts,
  );

  pane.editorView = view;

  // Apply current theme
  const theme = document.documentElement.getAttribute('data-theme') || 'dark';
  setTheme(view, theme);

  // Notify listener (e.g. keymode) so the new editor inherits global state
  if (onEditorCreatedCallback) onEditorCreatedCallback(pane);

  return view;
}

// ── Set what file a pane shows ────────────────────────────

export function setActivePaneFile(path, content, editorView) {
  const pane = getActivePane();
  if (!pane) return;
  pane.filePath = path;
  pane.content = content;
  pane.dirty = false;
  if (editorView) pane.editorView = editorView;
}

// ── Closing ───────────────────────────────────────────────

export function closeActivePane() {
  if (panes.length <= 1) return;

  const pane = getActivePane();
  if (!pane) return;

  // Destroy editor
  if (pane.editorView) {
    pane.editorView.destroy();
    pane.editorView = null;
  }

  // Remove DOM and adjacent resize handle
  const prevHandle = pane.element.previousElementSibling;
  if (prevHandle && prevHandle.classList.contains('pane-resize-handle')) {
    prevHandle.remove();
  } else {
    const nextHandle = pane.element.nextElementSibling;
    if (nextHandle && nextHandle.classList.contains('pane-resize-handle')) {
      nextHandle.remove();
    }
  }
  pane.element.remove();

  // Remove from list
  const idx = panes.findIndex((p) => p.id === pane.id);
  panes.splice(idx, 1);

  // If only one pane left, remove split class and reset flex
  const workspace = document.getElementById('workspace');
  if (workspace && panes.length === 1) {
    workspace.classList.remove('split-vertical', 'split-horizontal');
    panes[0].element.style.flex = '';
    // Remove any remaining resize handles
    workspace.querySelectorAll('.pane-resize-handle').forEach((h) => h.remove());
  }

  // Focus remaining pane
  activePaneId = panes[Math.min(idx, panes.length - 1)].id;
  updatePaneStyles();

  // Focus the remaining pane's editor
  const remaining = getActivePane();
  if (remaining) {
    focusEditorView(remaining.editorView);
  }
}

// ── Focus navigation ──────────────────────────────────────

/**
 * Move keyboard focus to an EditorView, robustly.
 *
 * `EditorView.focus()` alone is unreliable when the previously focused element
 * is another contentEditable (the other pane's editor): some engines — notably
 * WebKitGTK, which Tauri uses on Linux/WSL — silently defer or drop a focus
 * requested from a timer, leaving the caret in the source pane even though the
 * active-pane highlight already moved. We assert focus immediately and again on
 * the next animation frame, falling back to focusing the contentDOM directly.
 */
export function focusEditorView(view) {
  if (!view) return;

  const assert = () => {
    if (view.hasFocus) return;
    view.focus();
    // If the EditorView still didn't take focus, push it onto the contentDOM.
    if (!view.hasFocus && view.contentDOM && typeof view.contentDOM.focus === 'function') {
      view.contentDOM.focus({ preventScroll: true });
    }
  };

  assert();
  // Re-assert after layout to beat racing blur/focusout handlers and engines
  // that defer focus until the element has been measured.
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(assert);
  } else {
    setTimeout(assert, 0);
  }
}

export function focusPane(direction) {
  if (panes.length <= 1) return;

  const currentIndex = panes.findIndex((p) => p.id === activePaneId);
  if (currentIndex === -1) return;

  let targetIndex;
  if (direction === 'right' || direction === 'down') {
    targetIndex = Math.min(currentIndex + 1, panes.length - 1);
  } else {
    targetIndex = Math.max(currentIndex - 1, 0);
  }

  if (targetIndex !== currentIndex) {
    setActivePaneById(panes[targetIndex].id);
    focusEditorView(panes[targetIndex].editorView);
  }
}

/**
 * Pure decision for where keyboard focus belongs after a view-mode change.
 *
 * Hiding the focused element drops focus on <body>, where no keymap listens —
 * that is how preview-only mode ends up swallowing `j` / `k` / `gg`, which are
 * bound to the preview container, and editor-only mode ends up ignoring Vim
 * keys. Focus that sits in some other UI (filer, outline, AI panel, a dialog)
 * is never stolen.
 *
 * @param {'editor'|'split'|'preview'} mode the mode being applied
 * @param {'editor'|'preview'|'none'|'elsewhere'} focusIn where focus sits now
 *   ('none' = nowhere useful, e.g. <body> after the focused element was hidden)
 * @returns {'editor'|'preview'|'keep'}
 */
export function focusTargetForViewMode(mode, focusIn) {
  if (focusIn === 'elsewhere') return 'keep';
  if (mode === 'preview') return focusIn === 'preview' ? 'keep' : 'preview';
  if (mode === 'editor') return focusIn === 'editor' ? 'keep' : 'editor';
  // Split keeps both panes visible, so only rescue focus that is nowhere.
  return focusIn === 'none' ? 'editor' : 'keep';
}

// ── Internal ──────────────────────────────────────────────

function setActivePaneById(id) {
  activePaneId = id;
  updatePaneStyles();
}

function updatePaneStyles() {
  const workspace = document.getElementById('workspace');
  if (!workspace) return;

  workspace.querySelectorAll('.pane').forEach((el) => {
    el.classList.toggle('active', el.dataset.paneId === activePaneId);
  });
  // Per-pane controls are only shown while there is more than one pane.
  workspace.classList.toggle('multi-pane', panes.length > 1);
  // Every change of the active pane or the pane set passes through here, so
  // this is where the app hears about it (e.g. to show the active pane's mode
  // on the tab bar buttons).
  if (onActivePaneChangeCallback) onActivePaneChangeCallback(getActivePane());
}

// ── Clear panes showing a closed file ─────────────────────

export function clearPanesWithFile(filePath) {
  for (const pane of panes) {
    if (pane.filePath === filePath) {
      pane.filePath = null;
      pane.content = '';
      pane.dirty = false;
      if (pane.editorView) {
        pane.editorView.destroy();
        pane.editorView = null;
      }
      // Remove split view class so empty state fills the pane
      pane.element.classList.remove('view-split', 'view-preview');
      if (pane.editorContainer) {
        pane.editorContainer.innerHTML = emptyStateHtml();
      }
      if (pane.previewContainer) {
        pane.previewContainer.innerHTML = '';
      }
    }
  }
}

// ── Resize handle ────────────────────────────────────────

function initResizeHandle(handle, workspace, isVertical) {
  let startPos = 0;
  let startSizes = [];

  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    startPos = isVertical ? e.clientX : e.clientY;
    const paneEls = Array.from(workspace.querySelectorAll('.pane'));
    const totalSize = isVertical ? workspace.clientWidth : workspace.clientHeight;
    startSizes = paneEls.map((el) => {
      const rect = el.getBoundingClientRect();
      return isVertical ? rect.width : rect.height;
    });

    const onMouseMove = (ev) => {
      const delta = (isVertical ? ev.clientX : ev.clientY) - startPos;
      const handleIndex = Array.from(workspace.querySelectorAll('.pane-resize-handle')).indexOf(
        handle,
      );
      const totalSize = isVertical ? workspace.clientWidth : workspace.clientHeight;
      const handleSize = isVertical ? handle.offsetWidth : handle.offsetHeight;
      const available = totalSize - handleSize * (paneEls.length - 1);

      if (handleIndex >= 0 && handleIndex < startSizes.length - 1) {
        const newFirst = Math.max(100, startSizes[handleIndex] + delta);
        const newSecond = Math.max(100, startSizes[handleIndex + 1] - delta);
        const firstPct = (newFirst / available) * 100;
        const secondPct = (newSecond / available) * 100;
        paneEls[handleIndex].style.flex = `0 0 ${firstPct}%`;
        paneEls[handleIndex + 1].style.flex = `0 0 ${secondPct}%`;
      }
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    document.body.style.cursor = isVertical ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';
  });
}

// ── Apply theme to all panes ──────────────────────────────

export function applyThemeToAllPanes(theme) {
  for (const pane of panes) {
    if (pane.editorView) {
      setTheme(pane.editorView, theme);
    }
  }
}
