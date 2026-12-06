// app.js - Main orchestrator
import * as backend from './backend.js';
import { undo, redo } from '@codemirror/commands';
import {
  getContent,
  getCursor,
  getScroll,
  setCursor,
  setScroll,
  setFontSize,
  getFontSize,
  setContent,
  setContentFromDisk,
  scrollEditorToLine,
  jumpToLine,
  flashLine,
  createInlineEditor,
  registerPanesModule,
  registerImagePasteHandler,
  registerSaveHandler,
  toggleBold,
  toggleBullet,
  toggleNumbered,
  openSearch,
  setSourceCodeMode,
  setMarkdownAssist,
  convertSelectionToTable,
} from './core/editor.js';
import { setScrollPastEndEnabled } from './core/scroll-past-end.js';
import { shouldOpenAsCode } from './core/file-lang.js';
import {
  initOutline,
  updateOutline,
  setActiveOutlineLine,
  pickOutlineLine,
  clearOutline,
  focusOutline,
  setOutlineNumbersEnabled,
} from './core/outline.js';
import { isImagePath, mimeToExt, insertImageMarkdown } from './core/image-insert.js';
import { attachPanZoom } from './core/svg-panzoom.js';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { showToast } from './core/toast.js';
import { parseRemoteSpec, prefillFromClipboard, remoteSpecFromLaunch } from './core/remote-spec.js';
import { outdatedCliMessage } from './core/setup-hosts.js';
import {
  isRemotePath,
  remoteParent,
  remoteReach,
  splitRemotePath,
  displayRemotePath,
  resolveRemotePath,
  remoteSaveAsPath,
  saveAsCompletionQuery,
  saveAsCompletions,
  rewatchOnReconnect,
} from './core/remote-path.js';
import { escapeHtml } from './core/print-document.js';
import { createStatusBar } from './core/statusbar.js';
import { emptyStateHtml } from './core/empty-state.js';
import { showMenu } from './core/menu.js';
import { showTableGridPicker } from './core/table-grid.js';
import { taskToggleChange } from './core/task-list.js';
import {
  resolvePaneViewMode,
  ensurePaneViewControls,
  markViewModeButtons,
} from './core/pane-view-mode.js';
import { localImageUrl, PLACEHOLDER_SRC } from './core/local-image.js';
import { planStartup, startupNotice } from './core/startup-plan.js';
import {
  tableCellText,
  editTableCell,
  tableSize,
  adjacentCell,
  verticalCell,
} from './core/table-cell-edit.js';
import { applyTableOp } from './core/table-structure.js';
import {
  initMenuBar,
  toggleMenuBar,
  focusMenuBar,
  openMenuByAccessKey,
  moveOpenMenu,
  isMenuOpen,
} from './core/menubar.js';
import { createAltTap } from './core/menu-nav.js';
import { emptyTableModel, formatTableText } from './core/table.js';
import { promptDialog, confirmDialog } from './core/dialog.js';
import {
  initPreview,
  syncPreviewToLine,
  getLineFromPreview,
  setPlantumlEnabled,
  setSectionNumbersEnabled,
  setMermaidEnabled,
  setCodeHighlightEnabled,
  renderPreview,
  scrollToAnchor,
  invalidatePreviewBlocks,
  previewBlockRange,
} from './core/preview.js';
import {
  startInlineEdit,
  commitInlineEdit,
  cancelInlineEdit,
  focusInlineEdit,
  guessCursor,
  previewTableAt,
  tableCellElement,
  topLevelBlockOf,
  tableCellOf,
} from './core/preview-edit.js';
import { insertBlockChange, resolveGap, gapAfterLine } from './core/preview-insert.js';
import { createPreviewScheduler } from './core/preview-scheduler.js';
import * as perf from './core/perf-trace.js';
import {
  openTab,
  closeTab,
  duplicateTab,
  nextTab,
  prevTab,
  getActiveTab,
  markDirty,
  markClean,
  updateTabContent,
  updateTabCursor,
  updateTabScroll,
  updateTabPath,
  setTabChangeCallback,
  setBeforeTabChangeCallback,
  updateTabPreviewScroll,
  setTabPathChangeCallback,
  setTabContextMenuCallback,
  closeOtherTabs,
  closeTabsToRight,
  closeAllTabs,
  getTabsForSession,
  getActiveTabIndex,
  getAllTabs,
  setTabViewMode,
  getTabViewMode,
  setTabDiskHash,
  getTabDiskHash,
  getTabByPath,
} from './core/tabs.js';
import { sha256Hex } from './core/hash.js';
import { shouldWarnConflict, showConflictDialog, isOwnWriteEcho } from './core/save-conflict.js';
import { tabActionForKey } from './core/tab-keys.js';
import { createWaitTracker } from './core/wait-tracker.js';
import { setUiFontSize, getUiFontSize } from './core/ui-font.js';
import * as panesModule from './core/panes.js';
const {
  initPanes,
  splitVertical,
  splitHorizontal,
  closeActivePane,
  focusPane,
  getActivePane,
  getActivePaneView,
  getPaneByPreviewContainer,
  focusEditorView,
  focusTargetForViewMode,
  setCallbacks,
  createEditorInPane,
  getPaneCount,
} = panesModule;
import {
  initSidebar,
  loadDirectory,
  expandDir,
  toggleSidebar,
  highlightFile,
  getShowAllFiles,
  setRootPath,
  isSidebarVisible,
  showSidebar,
  hideSidebar,
  focusFiler,
  nextSidebarFocusAction,
} from './core/sidebar.js';
import { scheduleSave, restoreSession, saveSessionImmediate } from './core/session.js';
import {
  DEFAULT_WORKSPACE,
  normalizeStore,
  activeWorkspace,
  withSession,
  setActive,
  switchBlockers,
} from './core/workspaces.js';
import { openWorkspaceDialog } from './features/workspace/workspace-dialog.js';
import { initTheme } from './core/theme.js';
import {
  onContentChange,
  triggerSave,
  checkRecovery,
  contentsBeingWritten,
} from './core/autosave.js';
import {
  initFileWatcher,
  initDirectoryWatcher,
  watchVault,
  vaultHostLost,
  watchFile,
  unwatchFile,
  reloadFromDisk,
  showReloadBanner,
  dismissReloadBanner,
} from './core/file-watcher.js';
import {
  initKeymode,
  reapplyMode,
  cycleMode,
  setAppVersion,
  getMode,
  applyKeymode,
} from './core/keymode.js';
import { openSettings } from './settings.js';
import { openRemoteView, toggleRemoteView } from './features/remote/remote-view.js';
import { openFolderPicker } from './folder-picker.js';
import { openSavePicker } from './file-save-picker.js';
import { isOpenFileShortcut, isGoToPathShortcut, isPrintShortcut } from './core/open-shortcuts.js';
import { normalizeInputPath, parentDir, resolveRevealDir } from './core/pathnorm.js';

import { isLocalTauri } from './backend.js';
import { showAuthBanner } from './core/auth-banner.js';
import { AUTH_FAILED_EVENT, LOCKED_OUT_EVENT } from './browser-token.js';
import { openHelp } from './help.js';
import { checkForUpdates } from './core/updater.js';
import {
  initAICopilot,
  openComposerForView,
  initChatPanel,
  toggleAIPanel,
  updateSelectedContext,
  updateDocContext,
  isAIPanelOpen,
  focusAIPanelInput,
} from './features/ai-copilot.js';
import { initContextMenu } from './features/ai/context-menu.js';

// Default view mode for newly opened tabs and the fallback when no tab is
// active. Per-tab view modes live on each tab (see tabs.js setTabViewMode).
// Seeded from the restored session for backward compatibility.
let defaultViewMode = 'split';

// Source code mode: when on, non-Markdown files open with their own language as
// editor-only. Mirrors editor.js's flag so app-level open logic can branch.
let sourceCodeModeEnabled = false;

/** View mode of the active pane. */
function currentViewMode() {
  return paneViewMode(getActivePane());
}

/**
 * View mode a pane displays: its own choice, else the mode remembered for the
 * file it shows, else the default. Never another pane's or the active tab's —
 * that is what made one pane's switch flip the others (pane-view-mode.js).
 */
function paneViewMode(pane) {
  const tab = pane && pane.filePath ? getAllTabs().find((t) => t.path === pane.filePath) : null;
  return resolvePaneViewMode({
    paneMode: pane ? pane.viewMode : null,
    tabMode: tab ? getTabViewMode(tab.id) : null,
    defaultMode: defaultViewMode,
  });
}

// True for the primary "main" window. Only the main window restores and
// persists the global session; additional windows (label "win-*") open empty
// or with a file handed to them, and never overwrite session.json.
let isMainWindow = true;
// Workspaces (see the Workspaces section below). Declared up here because
// init reads them before the module body further down has run.
let workspaceStore = null;
let startupDirs = null; // browser mode's --open-dir / --root, kept for switches
let appVersion = '';

// Tabs a `fude --wait` process is blocked on; the host releases that process
// (exit 0 if the content was kept, 1 if discarded) when we report the close.
const waitTracker = createWaitTracker((path, saved) => {
  if (!isLocalTauri()) return;
  invoke('wait_tab_closed', { path, saved }).catch((e) =>
    console.warn('wait_tab_closed failed:', e),
  );
});

let vaultPath = '';
let config = {};

// 画面下部のステータスバー（現在ファイルのパスを常時表示）。
// vault 配下なら相対パス、長ければ先頭を畳む。判断は core/statusbar.js の純粋関数側。
const statusBar = createStatusBar({
  el: typeof document !== 'undefined' ? document.getElementById('status-bar') : null,
  getVaultPath: () => vaultPath,
  onCopy: () => showToast('パスをコピーしました'),
});

/** ステータスバーをアクティブタブの状態に合わせる。 */
function updateStatusBar() {
  const tab = getActiveTab();
  statusBar.render(tab ? tab.path : null);
}

/**
 * Single place to change the open folder: the status bar re-relativizes its
 * path and the sidebar header shows the new root.
 */
function setVaultPath(path) {
  vaultPath = path || '';
  updateStatusBar();
  setRootPath(vaultPath);
}

// Register panes module with editor.js so getCurrentView() works without circular imports
registerPanesModule(panesModule);

/** Helper: get the active pane's EditorView */
function currentView() {
  return getActivePaneView();
}

/** Move keyboard focus back to the active pane's editor (robustly). */
function focusActiveEditor() {
  focusEditorView(getActivePaneView());
}

/** Where keyboard focus sits relative to `pane`. See focusTargetForViewMode. */
function paneFocusLocation(pane) {
  const el = document.activeElement;
  if (!el || el === document.body) return 'none';
  if (pane) {
    // Preview first: pane.element contains the preview container too.
    if (pane.previewContainer && pane.previewContainer.contains(el)) return 'preview';
    if (pane.element && pane.element.contains(el)) return 'editor';
  }
  return 'elsewhere';
}

/**
 * Focus the half of the active pane the current view mode expects: the preview
 * container in preview-only mode (its j/k/gg navigation is bound there, and the
 * hidden editor cannot take focus), the editor otherwise. Used where the app
 * unconditionally grabbed the editor before.
 */
function focusActivePaneForMode() {
  const pane = getActivePane();
  if (pane && pane.previewContainer && paneViewMode(pane) === 'preview') {
    // preventScroll: the container is its own scroller; focusing it must not
    // yank the reader back to the top of the document.
    pane.previewContainer.focus({ preventScroll: true });
    return;
  }
  focusActiveEditor();
}

/**
 * Ctrl+Shift+E focus-cycle across the sidebar: hidden → filer → outline →
 * filer (loops, never hides). Esc is the way back to the editor. The decision
 * is computed by the pure nextSidebarFocusAction(); here we execute it.
 */
function cycleSidebarFocus() {
  const active = document.activeElement;
  const fileTree = document.getElementById('file-tree');
  const action = nextSidebarFocusAction({
    visible: isSidebarVisible(),
    focusInFiler: !!(fileTree && fileTree.contains(active)),
  });
  switch (action) {
    case 'show-filer':
      showSidebar();
      focusFiler();
      break;
    case 'focus-outline':
      focusOutline();
      break;
    case 'focus-filer':
    default:
      focusFiler();
      break;
  }
}

/**
 * Render a pane's preview right now, preserving its scroll position.
 *
 * Replacing innerHTML resets scrollTop to 0 and fires a scroll event, which
 * handlePreviewScroll would otherwise follow back into the editor. Claiming
 * 'editor' as the recent sync source makes its lockout swallow that bounce.
 */
function renderPanePreviewNow({ pane, content, basePath, filePath }) {
  const container = pane.previewContainer;
  // The pane may have been closed while the render was queued.
  if (!container || !container.isConnected) return;
  recordScrollSync('editor');
  const prevScrollTop = container.scrollTop;
  // Only the synchronous half (parse + innerHTML) is inside this measure;
  // renderPreview's diagram and highlight passes are async and report
  // themselves. Writing scrollTop back forces a layout of the tree that was
  // just rebuilt, so it is timed separately rather than folded into the render.
  perf.time('preview:render-sync', () => renderPreview(content, basePath, container, filePath));
  perf.time('preview:scroll-restore', () => {
    container.scrollTop = prevScrollTop;
  });
}

// Typing schedules preview renders through here instead of rendering on every
// keystroke; see core/preview-scheduler.js for why it is not a plain debounce.
// Call sites that render a pane themselves cancel its queued job first, so the
// same pane never renders twice for one change.
const previewScheduler = createPreviewScheduler(renderPanePreviewNow);

/** Re-render the preview in every pane (used after a live config change). */
function rerenderPreviews() {
  previewScheduler.cancelAll();
  for (const p of panesModule.getAllPanes()) {
    if (!p.previewContainer) continue;
    // A config change (extensions on/off, theme) leaves the Markdown identical,
    // so the incremental path would find nothing to do. Force a full rebuild.
    invalidatePreviewBlocks(p.previewContainer);
    const mode = paneViewMode(p);
    if (mode !== 'split' && mode !== 'preview') continue;
    const basePath = dirnameOf(p.filePath);
    renderPreview(p.content || '', basePath, p.previewContainer, p.filePath);
  }
}

/**
 * Return the parent directory of an OS path. Handles both POSIX (/) and
 * Windows (\) separators so basePath derivation works on every platform.
 * Returns '' if path is falsy or has no separator.
 */
function dirnameOf(path) {
  if (!path) return '';
  const lastSep = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return lastSep >= 0 ? path.substring(0, lastSep) : '';
}

const SIDEBAR_SPLIT_KEY = 'fude.sidebarSplit';
const SIDEBAR_WIDTH_KEY = 'fude.sidebarWidth';
const EDITOR_PREVIEW_RATIO_KEY = 'fude.editorPreviewRatio';

/**
 * Set up the drag handle between #file-tree and #outline-section. The split
 * is stored as a pixel height for #file-tree (driving --filetree-height)
 * and persisted to localStorage, with a sensible default of 50% on first use.
 */
function initSidebarResizer() {
  const resizer = document.getElementById('sidebar-resizer');
  const sidebar = document.getElementById('sidebar');
  const fileTree = document.getElementById('file-tree');
  if (!resizer || !sidebar || !fileTree) return;

  // Apply persisted size (if any) before any drag. Stored as integer pixels.
  try {
    const saved = parseInt(localStorage.getItem(SIDEBAR_SPLIT_KEY) || '', 10);
    if (Number.isFinite(saved) && saved > 0) {
      document.documentElement.style.setProperty('--filetree-height', `${saved}px`);
    }
  } catch {
    /* localStorage unavailable (private mode etc.) — keep CSS default */
  }

  const MIN_TREE_PX = 60;
  const MIN_OUTLINE_PX = 80;

  resizer.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = fileTree.getBoundingClientRect().height;
    const sidebarHeight = sidebar.getBoundingClientRect().height;
    const resizerHeight = resizer.getBoundingClientRect().height;
    const maxTree = sidebarHeight - resizerHeight - MIN_OUTLINE_PX - getSidebarHeaderHeight();
    resizer.classList.add('resizing');
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    const onMove = (mv) => {
      const next = Math.max(
        MIN_TREE_PX,
        Math.min(Math.max(MIN_TREE_PX, maxTree), startHeight + (mv.clientY - startY)),
      );
      document.documentElement.style.setProperty('--filetree-height', `${next}px`);
    };
    const onUp = () => {
      resizer.classList.remove('resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      try {
        const final = Math.round(fileTree.getBoundingClientRect().height);
        localStorage.setItem(SIDEBAR_SPLIT_KEY, String(final));
      } catch {
        /* ignore */
      }
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });

  // Double-click resets to the 50/50 default.
  resizer.addEventListener('dblclick', () => {
    document.documentElement.style.removeProperty('--filetree-height');
    try {
      localStorage.removeItem(SIDEBAR_SPLIT_KEY);
    } catch {
      /* ignore */
    }
  });
}

function getSidebarHeaderHeight() {
  const header = document.getElementById('sidebar-header');
  return header ? header.getBoundingClientRect().height : 0;
}

/**
 * Apply the persisted editor/preview ratio (0..1) to all panes via a global
 * CSS variable. A single value is shared across panes by design; per-pane
 * splits drift the user's mental model and add little for a markdown editor.
 */
function applySavedEditorPreviewRatio() {
  try {
    const raw = localStorage.getItem(EDITOR_PREVIEW_RATIO_KEY);
    const ratio = parseFloat(raw);
    if (Number.isFinite(ratio) && ratio > 0 && ratio < 1) {
      document.documentElement.style.setProperty(
        '--editor-pane-width',
        `${(ratio * 100).toFixed(2)}%`,
      );
    }
  } catch {
    /* localStorage unavailable — keep CSS default */
  }
}

/**
 * Copy dropped image files into the active document's `assets/` folder and
 * insert Markdown references at the cursor. Requires the active tab to be saved
 * (so we know where `assets/` should live).
 */
async function insertImageFiles(imagePaths, view) {
  const tab = getActiveTab();
  if (!tab || !tab.path) {
    showToast('画像を挿入するには、先にファイルを保存してください', { type: 'error' });
    return;
  }
  for (const imgPath of imagePaths) {
    try {
      const relPath = await backend.copyImageToAssets(imgPath, tab.path);
      insertImageMarkdown(view, relPath);
    } catch (e) {
      console.error('Failed to insert image:', e);
      showToast(`画像の挿入に失敗しました: ${e?.message || e}`, { type: 'error', duration: 8000 });
    }
  }
}

/**
 * Drag the vertical bar between editor and preview inside any pane via
 * event delegation. Drag updates --editor-pane-width as pixels for smooth
 * motion; on release we convert to a percent ratio and persist it.
 * Double-click on the resizer resets to the 50/50 default.
 */
function initEditorPreviewResizer() {
  applySavedEditorPreviewRatio();

  document.addEventListener('mousedown', (e) => {
    const resizer = e.target.closest && e.target.closest('.editor-preview-resizer');
    if (!resizer) return;
    const pane = resizer.closest('.pane');
    if (!pane || !pane.classList.contains('view-split')) return;
    if (e.button !== 0) return;

    const editorEl = pane.querySelector('.editor-pane');
    const previewEl = pane.querySelector('.preview-pane');
    if (!editorEl || !previewEl) return;

    e.preventDefault();
    const startX = e.clientX;
    const startEditorWidth = editorEl.getBoundingClientRect().width;
    const paneRect = pane.getBoundingClientRect();
    const resizerWidth = resizer.getBoundingClientRect().width;
    const MIN_SIDE_PX = 100;
    const maxEditorWidth = paneRect.width - resizerWidth - MIN_SIDE_PX;

    resizer.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (mv) => {
      const next = Math.max(
        MIN_SIDE_PX,
        Math.min(maxEditorWidth, startEditorWidth + (mv.clientX - startX)),
      );
      // Pixels during drag for snappy feedback; we convert to % on release.
      document.documentElement.style.setProperty('--editor-pane-width', `${next}px`);
    };
    const onUp = () => {
      resizer.classList.remove('resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);

      // Save as a ratio so the split survives window/pane resizes.
      const finalEditor = editorEl.getBoundingClientRect().width;
      const paneWidth = pane.getBoundingClientRect().width;
      if (paneWidth > 0) {
        const ratio = finalEditor / paneWidth;
        document.documentElement.style.setProperty(
          '--editor-pane-width',
          `${(ratio * 100).toFixed(2)}%`,
        );
        try {
          localStorage.setItem(EDITOR_PREVIEW_RATIO_KEY, String(ratio));
        } catch {
          /* ignore */
        }
      }
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });

  // Double-click on the resizer resets to the default 50/50.
  document.addEventListener('dblclick', (e) => {
    const resizer = e.target.closest && e.target.closest('.editor-preview-resizer');
    if (!resizer) return;
    document.documentElement.style.removeProperty('--editor-pane-width');
    try {
      localStorage.removeItem(EDITOR_PREVIEW_RATIO_KEY);
    } catch {
      /* ignore */
    }
  });
}

/**
 * Set up the drag handle on the right edge of #sidebar. The width drives
 * --sidebar-width (consumed by the #app grid template) and is persisted to
 * localStorage. Double-click resets to the CSS default.
 */
function initSidebarWidthResizer() {
  const resizer = document.getElementById('sidebar-width-resizer');
  const sidebar = document.getElementById('sidebar');
  if (!resizer || !sidebar) return;

  // Apply persisted width before any drag.
  try {
    const saved = parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY) || '', 10);
    if (Number.isFinite(saved) && saved > 0) {
      document.documentElement.style.setProperty('--sidebar-width', `${saved}px`);
    }
  } catch {
    /* localStorage unavailable — keep CSS default */
  }

  const MIN_WIDTH = 140;
  const MAX_WIDTH_RATIO = 0.6; // never let the sidebar exceed 60% of the viewport

  resizer.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebar.getBoundingClientRect().width;
    const maxWidth = Math.max(MIN_WIDTH, window.innerWidth * MAX_WIDTH_RATIO);
    resizer.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (mv) => {
      const next = Math.max(MIN_WIDTH, Math.min(maxWidth, startWidth + (mv.clientX - startX)));
      document.documentElement.style.setProperty('--sidebar-width', `${next}px`);
    };
    const onUp = () => {
      resizer.classList.remove('resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      try {
        const final = Math.round(sidebar.getBoundingClientRect().width);
        localStorage.setItem(SIDEBAR_WIDTH_KEY, String(final));
      } catch {
        /* ignore */
      }
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });

  // Double-click to reset to the CSS default.
  resizer.addEventListener('dblclick', () => {
    document.documentElement.style.removeProperty('--sidebar-width');
    try {
      localStorage.removeItem(SIDEBAR_WIDTH_KEY);
    } catch {
      /* ignore */
    }
  });
}

/**
 * Handle an image paste: save the clipboard image bytes into the active
 * document's `assets/` folder and insert a Markdown reference. Registered with
 * editor.js, which fires this when a paste contains image data.
 */
async function handleImagePaste(view, images) {
  const tab = getActiveTab();
  if (!tab || !tab.path) {
    showToast('画像を貼り付けるには、先にファイルを保存してください', { type: 'error' });
    return;
  }
  for (const { file, type } of images) {
    try {
      const buf = await file.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buf));
      const relPath = await backend.saveImageBytes(bytes, tab.path, mimeToExt(type));
      insertImageMarkdown(view, relPath);
    } catch (e) {
      console.error('Failed to paste image:', e);
      showToast(`画像の貼り付けに失敗しました: ${e?.message || e}`, {
        type: 'error',
        duration: 8000,
      });
    }
  }
}

// Wire the image-paste handler into the editor. The desktop writes into
// assets/ with a native command; browser mode's server has the same command
// (scripts/lib/assets.js).
registerImagePasteHandler(handleImagePaste);

// Let Emacs mode's native C-x C-s save the file.
registerSaveHandler(() => performSave({ forceDialog: false }));

// ── Initialization ─────────────────────────────────────────
async function init() {
  // Opt-in timing, driven from devtools as __fudePerf. Off until enabled, so
  // this only costs the property assignment.
  perf.installGlobal();
  try {
    config = await backend.getConfig();
  } catch {
    config = {
      theme: 'dark',
      features: { ai_copilot: false, diff_highlight: true },
      font_size: 14,
      ui_font_size: 14,
      key_mode: 'normal',
    };
  }

  initTheme(config.theme || 'dark');
  setPlantumlEnabled(config.features?.plantuml_preview);
  setMermaidEnabled(config.features?.mermaid_preview);
  setCodeHighlightEnabled(config.features?.code_highlight);
  sourceCodeModeEnabled = !!config.features?.source_code_mode;
  setSourceCodeMode(sourceCodeModeEnabled);
  // On unless switched off: configs written before the setting existed lack it.
  setScrollPastEndEnabled(config.features?.scroll_past_end !== false);
  setMarkdownAssist(config.features?.markdown_assist !== false);
  setSectionNumbersEnabled(!!config.features?.section_numbers);
  setOutlineNumbersEnabled(!!config.features?.outline_numbers);

  // Live-apply config changes saved from the Settings panel.
  window.addEventListener('fude:config-saved', (e) => {
    const saved = e.detail || {};
    config = saved;
    setPlantumlEnabled(saved.features?.plantuml_preview);
    setMermaidEnabled(saved.features?.mermaid_preview);
    setCodeHighlightEnabled(saved.features?.code_highlight);
    sourceCodeModeEnabled = !!saved.features?.source_code_mode;
    setSourceCodeMode(sourceCodeModeEnabled);
    setScrollPastEndEnabled(saved.features?.scroll_past_end !== false);
    setMarkdownAssist(saved.features?.markdown_assist !== false);
    setSectionNumbersEnabled(!!saved.features?.section_numbers);
    setOutlineNumbersEnabled(!!saved.features?.outline_numbers);
    if (saved.ui_font_size) setUiFontSize(saved.ui_font_size);
    rerenderPreviews();
  });

  // Stamp app version into title and mode badge ASAP so it's visible even if
  // a later init step throws. Tauri-only; browser mode just shows mode without version.
  if (isLocalTauri()) {
    try {
      const { getVersion } = await import('@tauri-apps/api/app');
      const ver = await getVersion();
      setAppVersion(ver);
      appVersion = ver;
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const appWindow = getCurrentWindow();
      isMainWindow = appWindow.label === 'main';
      await appWindow.setTitle(`Fude v${ver}`);
    } catch (e) {
      console.warn('Could not read/set app version:', e);
      setAppVersion('?');
    }
  }

  // Restore the keymode (normal / vim / emacs). Backward compat: legacy `vim_mode: true`.
  await initKeymode(config.key_mode || (config.vim_mode ? 'vim' : 'normal'));
  if (config.font_size) setFontSize(config.font_size);
  if (config.ui_font_size) setUiFontSize(config.ui_font_size);

  // Init preview for the default pane
  const previewEl = document.querySelector('.pane[data-pane-id="default"] .preview-pane');
  if (previewEl)
    initPreview(previewEl, {
      onSourceJump: handlePreviewSourceJump,
      onFileLink: handlePreviewFileLink,
      onTaskToggle: handlePreviewTaskToggle,
      onBlockEdit: handlePreviewBlockEdit,
      onBlockInsert: handlePreviewBlockInsert,
      onTableOp: handlePreviewTableOp,
      onHistory: handlePreviewHistory,
    });

  initPanes();

  // Wire up pane callbacks for editor changes, scroll sync, and selection changes
  setCallbacks({
    onChange: handlePaneContentChange,
    onScroll: handlePaneScroll,
    onPreviewScroll: handlePreviewScroll,
    onSelectionChange: handleSelectionChange,
    onSourceJump: handlePreviewSourceJump,
    onFileLink: handlePreviewFileLink,
    onTaskToggle: handlePreviewTaskToggle,
    onBlockEdit: handlePreviewBlockEdit,
    onBlockInsert: handlePreviewBlockInsert,
    onTableOp: handlePreviewTableOp,
    onHistory: handlePreviewHistory,
    // Panes added/closed or focus moved: the buttons follow the active pane.
    onActivePaneChange: () => {
      syncViewModeButtons();
      refreshOutlineActive();
    },
    onEditorCreated: () => {
      reapplyMode();
    },
  });

  // Init sidebar
  const fileTree = document.getElementById('file-tree');
  if (fileTree)
    initSidebar(fileTree, handleFileSelect, {
      sort: config.sidebar_sort || 'name_asc',
      showAllFiles: config.sidebar_show_all_files || false,
      onSettingsChange: handleSidebarSettingsChange,
      onContextMenu: handleFileContextMenu,
      onRootClick: (path) => copyText(path),
      onRootUp: handleFilerGoUp,
      onOpenFolder: handleOpenFolder,
      onRemoteOpen: handleRemoteOpenElsewhere,
    });

  // Init outline (document headings) below the file tree.
  const outlineList = document.getElementById('outline-list');
  if (outlineList) {
    initOutline(outlineList, {
      onJump: (line) => {
        // Jumping is a user-initiated move; skip the editor→preview lockout
        // that typing installs, but suppress the bounce-back from the editor
        // scroll event we are about to dispatch.
        recordScrollSync('editor');
        const view = currentView();
        if (view) jumpToLine(view, line);
        // In preview-only mode the editor is hidden and the editor→preview
        // scroll sync only runs in split mode, so scroll the preview directly.
        if (currentViewMode() === 'preview') {
          const pane = getActivePane();
          if (pane && pane.previewContainer) syncPreviewToLine(pane.previewContainer, line);
        }
      },
    });
  }

  // Sidebar resizer: drag to redistribute height between file-tree and
  // outline-section. Persist the split to localStorage so it survives
  // restart.
  initSidebarResizer();

  // Sidebar width resizer: drag the right edge of the sidebar to change
  // its horizontal width. Also persisted.
  initSidebarWidthResizer();

  // Editor↔Preview resizer: drag the thin bar between the editor and the
  // preview inside any pane. Uses event delegation so dynamically created
  // panes work without extra wiring.
  initEditorPreviewResizer();

  // Tab change callback
  setBeforeTabChangeCallback(saveActivePaneTabState);
  setTabChangeCallback(handleTabChange);
  setTabPathChangeCallback(handleTabPathChange);
  setTabContextMenuCallback(handleTabContextMenu);
  initFileWatcher(handleExternalFileChange);
  // Refresh the sidebar tree when files change anywhere under the open vault.
  initDirectoryWatcher(refreshTree);

  // Global keyboard shortcuts - capture at window level to override browser defaults
  window.addEventListener('keydown', handleGlobalKeys, true);

  // Alt の単押し検出。keydown は上の capture 側とは別に素通しで見て、
  // Alt を押している間に他のキーが来たら単押しではないと判断する。
  window.addEventListener('keydown', (e) => altTap.keydown(e), true);
  window.addEventListener('keyup', (e) => altTap.keyup(e), true);
  // フォーカスが外れた間の押下は無効（Alt+Tab でウィンドウを切り替えたときに
  // 戻ってきてメニューが開くのを防ぐ）
  window.addEventListener('blur', () => altTap.reset());

  // TODO: Vim ESC/Ctrl+[ handling for browser mode - pending research

  // When editor loses focus, re-focus it
  document.addEventListener('focusout', (e) => {
    // Only re-focus if nothing else meaningful got focus
    setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body || active.tagName === 'HTML') {
        // AIパネル内をクリック/選択中ならエディタに戻さない
        const aiPanel = document.getElementById('ai-panel');
        if (aiPanel && (aiPanel.contains(active) || aiPanel.matches(':hover'))) return;
        // Route by view mode: in preview-only the editor is hidden and cannot
        // take focus, so aiming at it would leave focus stranded on <body>.
        focusActivePaneForMode();
      }
    }, 10);
  });

  // Ctrl+mouse wheel zoom (debounced to prevent freezing)
  let zoomTimeout = null;
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (zoomTimeout) return;
        zoomTimeout = setTimeout(() => {
          zoomTimeout = null;
        }, 50);
        if (e.deltaY < 0) {
          setFontSize(Math.min(32, getFontSize() + 1));
        } else {
          setFontSize(Math.max(10, getFontSize() - 1));
        }
      }
    },
    { passive: false },
  );

  // Sidebar toggle buttons
  const sidebarToggle = document.getElementById('sidebar-toggle');
  if (sidebarToggle) sidebarToggle.addEventListener('click', toggleSidebarAndSave);
  const sidebarOpen = document.getElementById('sidebar-open');
  if (sidebarOpen) sidebarOpen.addEventListener('click', toggleSidebarAndSave);

  // タブバー右端の表示切替（マウス操作用）。キーボードの
  // Ctrl+Shift+J/K/L と同じ setViewMode を呼ぶだけで、状態は一箇所に保つ。
  document.querySelectorAll('.view-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setViewMode(btn.dataset.mode));
  });

  // Menu bar. Toggled with Ctrl+Shift+B, and revealed by a bare Alt tap — but
  // the browser claims Alt for its own menu, so in browser mode the bar starts
  // visible instead of leaving these commands unreachable.
  const menuBarEl = document.getElementById('menu-bar');
  if (menuBarEl) {
    initMenuBar(menuBarEl, buildMenuDefinition(), { defaultVisible: !isLocalTauri() });
  }

  // Additional windows are handed a file to open via take_open_request; the
  // main window relies on the cli-args event instead (so this stays null there).
  let pendingOpen = null;
  // `fude ssh://host/path` at a cold start: the host's agent asks for the tab
  // through the `cli-args` event, which is only listened to further down, so
  // opening it right away lost the tab. It is opened once the listeners exist.
  let deferredRemoteLaunch = null;
  const deferRemoteLaunch = (path) => {
    if (!remoteSpecFromLaunch(path)) return false;
    deferredRemoteLaunch = path;
    return true;
  };
  if (isLocalTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      pendingOpen = await invoke('take_open_request');
    } catch {
      /* ignore */
    }
  }

  // Try restore session — only the main window restores the global session,
  // which is the active workspace's (see workspaces.js).
  let session = null;
  if (isMainWindow) {
    workspaceStore = await loadWorkspaceStore();
    session = activeWorkspace(workspaceStore).session;
    updateWorkspaceTitle();
  }
  // Browser mode: the launch options (--open-dir / --root) decide, together
  // with the session, what opens. See startup-plan.js.
  let startup = null;
  if (isMainWindow && !isLocalTauri()) {
    try {
      startup = await backend.getStartupDirs();
    } catch {
      /* older/unauthorized server: fall back to the session alone */
    }
  }
  startupDirs = startup;
  const plan = planWorkspaceRestore(session);
  // Anything that could not be restored is reported once, instead of the
  // silent empty sidebar this used to produce.
  const failedPaths = [];

  if (plan.restoreSession) {
    // Check for crash recovery temp files
    const tabPaths = plan.tabs.map((t) => t.path).filter(Boolean);
    const recoverable = await checkRecovery(tabPaths);
    const recoverableMap = {};
    for (const info of recoverable) {
      recoverableMap[info.original_path] = info.temp_path;
    }
    const recoverablePaths = Object.keys(recoverableMap);

    // First, open the folder and all tabs with saved content
    await applySessionState(session, plan, failedPaths);

    // Then ask about recovery if temp files exist
    if (recoverablePaths.length > 0) {
      const names = recoverablePaths.map((p) => p.split('/').pop()).join(', ');
      showRecoveryDialog(
        names,
        async () => {
          // Recover: replace tab content with temp file content
          for (const path of recoverablePaths) {
            try {
              const tempContent = await backend.readFile(recoverableMap[path]);
              const tab = getAllTabs().find((t) => t.path === path);
              if (tab) {
                updateTabContent(tab.id, tempContent);
                markDirty(tab.id);
                // If this is the active tab, reload the editor
                const active = getActiveTab();
                if (active && active.id === tab.id) {
                  const view = currentView();
                  if (view) {
                    setContent(view, tempContent);
                  }
                }
              }
            } catch {
              /* ignore */
            }
          }
        },
        async () => {
          // Decline: delete temp files
          for (const path of recoverablePaths) {
            try {
              await backend.deleteTempFile(path);
            } catch {
              /* ignore */
            }
          }
        },
      );
    }

    // A CLI launch path arrives alongside a restored session: open it as an
    // additional tab on top, matching the pre-queue (`cli-args` event) behavior.
    if (pendingOpen && pendingOpen.path && !deferRemoteLaunch(pendingOpen.path)) {
      await openPath(pendingOpen.path);
    }
  } else if (pendingOpen && pendingOpen.path) {
    // A new window opened with a specific file (e.g. "open in new window").
    if (!deferRemoteLaunch(pendingOpen.path)) await openPath(pendingOpen.path);
  } else {
    // The folder fude-browser was launched with (--open-dir, else --root).
    if (!isLocalTauri()) {
      let openDir = null;
      try {
        openDir = startup ? plan.vault : await backend.getOpenDir();
        if (openDir) {
          setVaultPath(openDir);
          const tree = await backend.readDirTree(openDir, getShowAllFiles());
          loadDirectory(tree);
          watchVault(vaultPath);
        }
      } catch (e) {
        console.warn('Failed to open the startup folder:', openDir, e);
        if (openDir) failedPaths.push(openDir);
      }
    }
    openTab(
      null,
      '# Welcome to Fude\n\nOpen a file with **Ctrl+O**, a folder with **Ctrl+Shift+O**, or start a new tab with **Ctrl+Shift+T**.\n',
    );
    applyViewMode();
  }

  const notice = startupNotice({ skipped: plan.skipped, failed: failedPaths });
  if (notice) showToast(notice, { type: 'error', duration: 10000 });

  // Listen for CLI args and drag-drop events from Tauri
  if (isLocalTauri()) {
    const { listen } = await import('@tauri-apps/api/event');
    // Paths to open are sent to one window; `listen` would hear those meant
    // for the other windows too (and open, say, their remote place here).
    backend.listenToThisWindow('cli-args', async (event) => {
      const path = event.payload?.path;
      if (!path) return;
      if (event.payload?.wait) waitTracker.add(path);
      const ok = await openPath(path);
      // `fude --wait new.md`: the file need not exist yet. Bind an empty tab
      // to the path so saving creates it, instead of leaving the caller hung.
      if (!ok && event.payload?.wait) openTab(path, '');
    });
    if (deferredRemoteLaunch) openPath(deferredRemoteLaunch);
    // A remote fude-cli agent went away: its tabs stay open (edits are kept in
    // the autosave temp file) but cannot be saved until it reconnects.
    listen('remote-disconnected', (event) => {
      const host = event.payload?.host;
      if (host) {
        vaultHostLost(host);
        showToast(`${host} との接続が切れました（再接続するまで保存できません）`, {
          type: 'error',
        });
      }
    });
    // The link to an agent the app started dropped (sleep, a network change):
    // it is being started again. Its watches went with it.
    listen('remote-reconnecting', (event) => {
      const host = event.payload?.host;
      if (!host) return;
      vaultHostLost(host);
      showToast(`${host} との接続が切れました。再接続しています…`);
    });
    // ... and is back: the tabs can be saved again; ask the new agent to
    // watch what the old one did, and catch up on what changed meanwhile.
    listen('remote-reconnected', (event) => {
      const host = event.payload?.host;
      if (!host) return;
      showToast(`${host} に再接続しました`);
      const again = rewatchOnReconnect(
        host,
        vaultPath,
        getAllTabs().map((t) => t.path),
      );
      if (again.vault) {
        watchVault(again.vault);
        refreshTree();
      }
      for (const p of again.files) watchFile(p);
    });
    listen('remote-reconnect-failed', (event) => {
      const host = event.payload?.host;
      if (!host) return;
      showToast(
        `${host} に再接続できませんでした。もう一度開いてください（それまで保存できません）`,
        {
          type: 'error',
          duration: 10000,
        },
      );
    });
    // A host connected with a fude-cli older than this app (told once per host).
    listen('remote-cli-outdated', (event) => {
      const { host, cli, gui } = event.payload || {};
      if (host && cli && gui) showToast(outdatedCliMessage(host, cli, gui), { duration: 10000 });
    });
    // Only now can a `fude --wait` request be acted on, so only now does the
    // host start accepting them (the listener above must exist first).
    if (isMainWindow) {
      invoke('gui_ready').catch((e) => console.warn('gui_ready failed:', e));
    }

    // Handle files dropped from the file manager: images are inserted into the
    // active editor, everything else opens as a tab (previous behavior).
    listen('tauri://drag-drop', async (event) => {
      const paths = event.payload?.paths;
      if (!paths || paths.length === 0) return;

      const view = currentView();
      const images = view ? paths.filter(isImagePath) : [];
      const others = view ? paths.filter((p) => !isImagePath(p)) : paths;

      if (images.length > 0) {
        // Move the cursor to the drop location when we can map it; otherwise
        // fall back to inserting at the current cursor position.
        const pos = event.payload?.position;
        if (pos) {
          try {
            const dpr = window.devicePixelRatio || 1;
            const offset = view.posAtCoords({ x: pos.x / dpr, y: pos.y / dpr });
            if (offset != null) view.dispatch({ selection: { anchor: offset } });
          } catch {
            /* best-effort: keep current cursor */
          }
        }
        await insertImageFiles(images, view);
      }

      for (const filePath of others.slice(0, 20)) {
        await openPath(filePath);
      }
    });
  }

  // Prevent browser default drag-drop behavior (opening the file)
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());

  // Auto-focus the active pane when the window gains focus (the preview
  // container in preview-only mode, the editor otherwise). An edit open in the
  // preview keeps the focus: moving it elsewhere would finish the edit, and
  // coming back by clicking into that edit is how the user resumes it.
  window.addEventListener('focus', () => {
    if (focusInlineEdit()) return;
    focusActivePaneForMode();
  });

  // Warn on window close if unsaved changes (Tauri).
  // Title/version are set earlier in init() so they appear ASAP.
  if (isLocalTauri()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const appWindow = getCurrentWindow();
    appWindow.onCloseRequested(async (event) => {
      const hasDirty = getAllTabs().some((t) => t.dirty);
      if (hasDirty) {
        event.preventDefault();
        showCloseAppDialog(async () => {
          const { exit } = await import('@tauri-apps/plugin-process');
          await exit(0);
        });
      }
    });
  }

  // Initialize AI Copilot
  initAICopilot(config);

  // Initialize AI Chat panel if copilot is enabled
  if (config.features?.ai_copilot && config.has_api_key) {
    const aiPanelContent = document.getElementById('ai-panel-content');
    if (aiPanelContent) {
      await initChatPanel(aiPanelContent, {
        getVaultPath: () => vaultPath,
        getActiveView: () => currentView(),
      });
      // Set initial doc context from current tab
      const activeTab = getActiveTab();
      if (activeTab) {
        updateDocContext(activeTab.path, activeTab.content);
      }
    }
  }

  // Initialize AI context menu (right-click on selected text)
  initContextMenu({
    getActiveView: () => currentView(),
    onAskAI: (selectedText) => {
      const app = document.getElementById('app');
      if (!app?.classList.contains('ai-panel-open')) {
        toggleAIPanel(selectedText);
      } else {
        updateSelectedContext(selectedText);
      }
      // Lazy-init chat panel if needed
      const aiPanelContent = document.getElementById('ai-panel-content');
      if (aiPanelContent && !aiPanelContent.hasChildNodes()) {
        initChatPanel(aiPanelContent, {
          getVaultPath: () => vaultPath,
          getActiveView: () => currentView(),
        });
        if (selectedText) updateSelectedContext(selectedText);
      }
      // Focus the chat textarea
      setTimeout(() => {
        const textarea = document.querySelector('.ai-chat-textarea');
        if (textarea) textarea.focus();
      }, 100);
    },
    onComposer: (view) => {
      openComposerForView(view);
    },
    onConvertTable: () => convertSelectionToTableAction(),
    previewTableCell: previewTableCellTarget,
  });

  // AI panel close button
  const aiPanelClose = document.getElementById('ai-panel-close');
  if (aiPanelClose) {
    aiPanelClose.addEventListener('click', toggleAIPanel);
  }

  // AI panel resize handle
  const aiPanel = document.getElementById('ai-panel');
  if (aiPanel) {
    const resizeHandle = document.createElement('div');
    resizeHandle.className = 'ai-panel-resize-handle';
    aiPanel.prepend(resizeHandle);

    let startX = 0;
    let startWidth = 0;

    resizeHandle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      startX = e.clientX;
      startWidth = aiPanel.getBoundingClientRect().width;
      const onMouseMove = (e) => {
        const delta = startX - e.clientX;
        const newWidth = Math.min(600, Math.max(200, startWidth + delta));
        document.documentElement.style.setProperty('--ai-panel-width', newWidth + 'px');
      };
      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  }

  // Check for updates (non-blocking)
  checkForUpdates();
}

// ── Pane content/scroll callbacks ──────────────────────────

// Debounce the outline rebuild during typing — heading extraction is cheap
// but the resulting DOM diff isn't free, and we only need the outline to
// catch up when the user pauses.
const OUTLINE_DEBOUNCE_MS = 300;
let outlineDebounceTimer = null;
function scheduleOutlineUpdate(text) {
  if (outlineDebounceTimer) clearTimeout(outlineDebounceTimer);
  outlineDebounceTimer = setTimeout(() => {
    outlineDebounceTimer = null;
    updateOutline(text);
  }, OUTLINE_DEBOUNCE_MS);
}

function handlePaneContentChange(pane, newContent) {
  // Find the tab for the active pane
  const tab = getActiveTab();
  if (!tab) return;

  updateTabContent(tab.id, newContent);
  markDirty(tab.id);
  onContentChange(tab.path, newContent);

  // Update AI doc context with latest content
  updateDocContext(tab.path, newContent);

  // Outline updates ride a debounce so we don't rebuild the heading list on
  // every keystroke.
  scheduleOutlineUpdate(newContent);

  if (currentViewMode() === 'split' || currentViewMode() === 'preview') {
    // Gate editor→preview sync for a short window. CM reflows line wrap and
    // may scrollIntoView the cursor on each keystroke, which would otherwise
    // drive syncPreviewToLine and shake the preview. This tracks keystrokes,
    // not renders, so it stays here rather than moving into the scheduler.
    typingLockoutUntil = Date.now() + TYPING_PREVIEW_SYNC_LOCKOUT_MS;
    // Coalesced rather than rendered inline: a full markdown parse plus an
    // innerHTML replacement per keystroke is the most expensive thing the
    // editor does while typing, and it scales with document size. The
    // scheduler's max wait keeps the preview live during a sustained burst.
    previewScheduler.schedule(pane, {
      pane,
      content: newContent,
      basePath: dirnameOf(tab.path),
      filePath: tab.path,
    });
  }

  scheduleSessionSave();
}

// Bidirectional scroll sync uses a short lockout: when one side drives a sync,
// the other side ignores its own scroll events for SCROLL_LOCKOUT_MS so the
// programmatic scrollTop assignment doesn't bounce back as a feedback loop.
const SCROLL_LOCKOUT_MS = 100;
let lastScrollSyncTime = 0;
let lastScrollSyncSource = null;

// Separate gate for editor scrolls that fire as side-effects of typing
// (line-wrap reflow, cursor scrollIntoView, etc.). Without this, every
// keystroke nudges the preview via syncPreviewToLine and the preview
// visually jitters. Tuned long enough to absorb the burst that follows
// a single character insert but short enough that the user's own scroll
// resumes syncing immediately after they stop typing.
const TYPING_PREVIEW_SYNC_LOCKOUT_MS = 250;
let typingLockoutUntil = 0;

function shouldHandleScroll(source) {
  if (lastScrollSyncSource && lastScrollSyncSource !== source) {
    if (Date.now() - lastScrollSyncTime < SCROLL_LOCKOUT_MS) return false;
  }
  return true;
}

function recordScrollSync(source) {
  lastScrollSyncTime = Date.now();
  lastScrollSyncSource = source;
}

function handlePaneScroll(pane, info) {
  const { topLine, ratio } = info || {};
  if (paneViewMode(pane) !== 'split' || !pane.previewContainer) return;
  // Skip preview sync while we're absorbing the editor-scroll burst that
  // immediately follows a doc-change. Otherwise the preview jitters with
  // every keystroke.
  if (Date.now() < typingLockoutUntil) return;
  if (!shouldHandleScroll('editor')) return;
  recordScrollSync('editor');
  if (typeof topLine === 'number') {
    syncPreviewToLine(pane.previewContainer, topLine);
  } else if (typeof ratio === 'number') {
    const maxScroll = pane.previewContainer.scrollHeight - pane.previewContainer.clientHeight;
    pane.previewContainer.scrollTop = maxScroll * ratio;
  }
}

// Re-pick the outline highlight for the active pane: cursor line in editor /
// split mode, top-of-preview line in preview-only mode (see pickOutlineLine).
// Other panes are ignored — the outline shows the active pane's document.
function refreshOutlineActive(pane = getActivePane()) {
  if (!pane || pane !== getActivePane()) return;
  const view = pane.editorView;
  let cursorLine = null;
  if (view) {
    try {
      cursorLine = view.state.doc.lineAt(view.state.selection.main.head).number;
    } catch {
      /* fall through to pickOutlineLine's default */
    }
  }
  const viewMode = paneViewMode(pane);
  const previewTopLine =
    viewMode === 'preview' && pane.previewContainer
      ? getLineFromPreview(pane.previewContainer)
      : null;
  setActiveOutlineLine(pickOutlineLine({ viewMode, cursorLine, previewTopLine }));
}

function handlePreviewScroll(pane) {
  if (paneViewMode(pane) === 'preview') refreshOutlineActive(pane);
  if (paneViewMode(pane) !== 'split' || !pane.editorView) return;
  if (!shouldHandleScroll('preview')) return;
  const line = getLineFromPreview(pane.previewContainer);
  if (line === null) return;
  recordScrollSync('preview');
  scrollEditorToLine(pane.editorView, line);
}

// Ctrl/Cmd+click in the preview → move the editor cursor to the matching source
// line. Mirrors the outline "jump to heading" wiring (recordScrollSync +
// jumpToLine), plus a flash so the landing spot is obvious.
function handlePreviewSourceJump(line, container) {
  const pane = getPaneByPreviewContainer(container) || getActivePane();
  if (!pane || !pane.editorView) return;
  // User-initiated move: suppress the bounce-back from the editor scroll we're
  // about to cause (same guard the outline jump uses).
  recordScrollSync('editor');
  // In preview-only mode the editor is hidden; reveal it so the cursor lands
  // somewhere visible (same policy as opening a file from the sidebar).
  if (currentViewMode() === 'preview') setViewMode('split');
  jumpToLine(pane.editorView, line);
  flashLine(pane.editorView, line);
}

// Checkbox click in the preview → flip the task marker in the source. The edit
// goes through the pane's editor like any keystroke, so undo, dirty state,
// pane mirroring and the preview re-render all follow from it.
function handlePreviewTaskToggle(line, wasChecked, container) {
  const pane = getPaneByPreviewContainer(container) || getActivePane();
  const view = pane && pane.editorView;
  if (!view || line < 1 || line > view.state.doc.lines) return;
  const docLine = view.state.doc.line(line);
  const change = taskToggleChange(docLine.text, docLine.from, wasChecked);
  if (!change) return;
  view.dispatch({ changes: change, userEvent: 'input.task-toggle' });
}

// Ctrl+Z / Ctrl+Y with the preview focused (or Ctrl+Z in an inline editor
// with nothing left to undo there) → step the pane's source history. Every
// preview edit is a change to that editor, so this undoes it, wherever the
// editor itself is (hidden in preview-only mode included).
function handlePreviewHistory(action, container) {
  const pane = getPaneByPreviewContainer(container) || getActivePane();
  const view = pane && pane.editorView;
  if (!view) return;
  if (action === 'undo') undo(view);
  else if (action === 'redo') redo(view);
}

// Double-click in the preview → edit that block's source in place. The edit
// is written back as one change to the pane's editor when it finishes, so it
// is a single undo step there, and everything downstream (dirty state, pane
// mirroring, preview re-render) follows as for typing.
function handlePreviewBlockEdit({ line, blockEl, word, container, cell, caretAtEnd = false }) {
  const pane = getPaneByPreviewContainer(container) || getActivePane();
  const view = pane && pane.editorView;
  if (!view) return;
  const doc = view.state.doc;
  const range = previewBlockRange(doc.toString(), line, pane.filePath);
  // No block-level source for this spot (e.g. a whole-file diagram): the next
  // best thing is taking the user to the source.
  if (!range || range.to > doc.lines) {
    handlePreviewSourceJump(line, container);
    return;
  }
  const from = doc.line(range.from).from;
  const to = doc.line(range.to).to;
  const original = doc.sliceString(from, to);
  const filePath = pane.filePath;

  // Write the block's new source back. The source may have moved on while the
  // edit was open (typing in the editor, a reload, another tab in this pane).
  // Writing at stale offsets would corrupt it, so only apply onto exactly what
  // was edited; otherwise keep the user's text.
  const apply = (newBlock, userText) => {
    if (newBlock === original) return;
    const intact =
      pane.editorView === view &&
      pane.filePath === filePath &&
      view.state.sliceDoc(from, to) === original;
    if (!intact) {
      keepUnappliedEdit(userText);
      return;
    }
    view.dispatch({ changes: { from, to, insert: newBlock }, userEvent: 'input.preview-edit' });
  };

  // A cell of a top-level table: edit just that cell's source, on one line.
  const cellText = cell ? tableCellText(original, cell.row, cell.col) : null;
  if (cell && cellText !== null) {
    startInlineEdit({
      container,
      blockEl,
      cellEl: cell.cellEl,
      text: cellText,
      cursor: caretAtEnd ? cellText.length : guessCursor(cellText, word),
      mountEditor: (host, text, handlers, cursor) => {
        const inline = createInlineEditor(host, text, handlers, cursor, { singleLine: true });
        applyKeymode(inline);
        return inline;
      },
      onUndoPast: () => handlePreviewHistory('undo', container),
      onCommit: (edited) => {
        if (edited === cellText) return;
        const newBlock = editTableCell(original, cell.row, cell.col, edited);
        if (newBlock !== null) apply(newBlock, edited);
      },
      onCancel: (edited) => {
        if (edited !== cellText) keepUnappliedEdit(edited);
      },
      onTableOp: (op) =>
        handlePreviewTableOp({ container, line, op, row: cell.row, col: cell.col }),
      onMove: (dir) => {
        const size = tableSize(original);
        const vertical = dir === 'down' || dir === 'up';
        const next =
          size &&
          (vertical
            ? verticalCell(size.rows, size.cols, cell.row, cell.col, dir === 'down' ? 1 : -1)
            : adjacentCell(size.rows, size.cols, cell.row, cell.col, dir));
        // Tab past the last cell: a new row, as in a spreadsheet. Enter on the
        // last row only finishes the edit (no row appears unasked).
        if (!next && size && dir === 1) {
          handlePreviewTableOp({ container, line, op: 'row-below', row: size.rows - 1, col: 0 });
          return;
        }
        if (!next) return;
        // The commit queued a re-render that will rebuild this table. Run it
        // now, so the neighbour is opened in the table that stays on screen
        // rather than in one about to be replaced.
        previewScheduler.flush(pane);
        const table = previewTableAt(container, line);
        const cellEl = table && tableCellElement(table, next.row, next.col);
        if (!cellEl) return;
        handlePreviewBlockEdit({
          line,
          blockEl: table,
          word: '',
          container,
          cell: { cellEl, ...next },
          caretAtEnd: true,
        });
      },
    });
    return;
  }

  startInlineEdit({
    container,
    blockEl,
    text: original,
    cursor: guessCursor(original, word),
    mountEditor: (host, text, handlers, cursor) => {
      const inline = createInlineEditor(host, text, handlers, cursor);
      applyKeymode(inline);
      return inline;
    },
    onUndoPast: () => handlePreviewHistory('undo', container),
    onCommit: (edited) => apply(edited, edited),
    onCancel: (edited) => {
      if (edited !== original) keepUnappliedEdit(edited);
    },
  });
}

// A row or column added to / removed from a preview table: the "+" on its
// edges, its cell's right-click menu, or the cell editor's keys (Ctrl+Enter
// etc.). The table's source is rewritten as one change (one undo step), the
// preview re-rendered, and, after an insert, the new cell opened for typing.
function handlePreviewTableOp({ container, line, op, row, col }) {
  const pane = getPaneByPreviewContainer(container) || getActivePane();
  const view = pane && pane.editorView;
  if (!view || container.dataset.wholeFile) return;

  // An edit still open goes in first, and its re-render with it.
  commitInlineEdit();
  previewScheduler.flush(pane);

  const doc = view.state.doc;
  const range = previewBlockRange(doc.toString(), line, pane.filePath);
  if (!range || range.to > doc.lines) return;
  const from = doc.line(range.from).from;
  const to = doc.line(range.to).to;
  const original = doc.sliceString(from, to);
  const result = applyTableOp(original, op, row, col);
  if (!result) return;
  if (result.text !== original) {
    view.dispatch({
      changes: { from, to, insert: result.text },
      userEvent: 'input.preview-table',
    });
  }
  previewScheduler.flush(pane);

  if (op === 'row-delete' || op === 'col-delete') {
    container.focus({ preventScroll: true });
    return;
  }
  const table = previewTableAt(container, line);
  const cellEl = table && tableCellElement(table, result.row, result.col);
  if (!cellEl) return;
  handlePreviewBlockEdit({
    line,
    blockEl: table,
    word: '',
    container,
    cell: { cellEl, row: result.row, col: result.col },
    caretAtEnd: true,
  });
}

/**
 * The preview table cell a right-click landed on, for the context menu: where
 * it is and how big its table is. Null outside a top-level table, or where the
 * preview can't be edited.
 */
function previewTableCellTarget(container, target) {
  const pane = getPaneByPreviewContainer(container);
  if (!pane || !pane.editorView || container.dataset.wholeFile) return null;
  const blockEl = topLevelBlockOf(container, target);
  const cell = blockEl && tableCellOf(blockEl, target);
  if (!cell) return null;
  const line = parseInt(blockEl.getAttribute('data-source-line'), 10);
  if (!Number.isFinite(line)) return null;
  const size = {
    rows: blockEl.querySelectorAll('tbody > tr').length + 1,
    cols: cell.cellEl.parentElement.children.length,
  };
  return {
    size,
    row: cell.row,
    run: (op) => handlePreviewTableOp({ container, line, op, row: cell.row, col: cell.col }),
  };
}

// "+" in the preview's left margin → write a new block at that boundary. An
// empty inline editor opens there; what is typed goes into the source as a
// block of its own, as one change (one undo step) to the pane's editor.
function handlePreviewBlockInsert({ container, prevEl, nextEl }) {
  const pane = getPaneByPreviewContainer(container) || getActivePane();
  const view = pane && pane.editorView;
  if (!view || container.dataset.wholeFile) return;

  // An edit still open goes in first, and its re-render with it, so the
  // boundary is looked up in the document and the preview as they then stand.
  commitInlineEdit();
  previewScheduler.flush(pane);

  const gap = resolveGap(container, prevEl, nextEl);
  if (!gap) return;
  const doc = view.state.doc;
  const text = doc.toString();
  const filePath = pane.filePath;

  const afterLine = gapAfterLine(gap, doc.lines, (line) => previewBlockRange(text, line, filePath));
  if (afterLine === null) return;

  startInlineEdit({
    container,
    blockEl: gap.el,
    insert: gap.where,
    text: '',
    mountEditor: (host, initial, handlers, cursor) => {
      const inline = createInlineEditor(host, initial, handlers, cursor);
      applyKeymode(inline);
      return inline;
    },
    onUndoPast: () => handlePreviewHistory('undo', container),
    onCommit: (edited) => {
      const change = insertBlockChange(text, afterLine, edited);
      if (!change) return;
      // The line was counted in the document as it was when the editor
      // opened. If it has changed since (typing in the editor, a reload, the
      // same file edited in another pane), that line may be somewhere else.
      const intact =
        pane.editorView === view && pane.filePath === filePath && view.state.doc.eq(doc);
      if (!intact) {
        keepUnappliedEdit(edited);
        return;
      }
      view.dispatch({ changes: change, userEvent: 'input.preview-insert' });
    },
    onCancel: (edited) => {
      if (edited.trim()) keepUnappliedEdit(edited);
    },
  });
}

// An inline edit that could not be written back is not thrown away silently.
function keepUnappliedEdit(text) {
  try {
    navigator.clipboard.writeText(text);
  } catch {
    /* clipboard unavailable — the toast still explains */
  }
  showToast(
    'プレビューでの編集を反映できませんでした（文書が変わったため）。編集内容はクリップボードにコピーしました',
    {
      type: 'error',
      duration: 8000,
    },
  );
}

function handleSelectionChange(selectedText, pane) {
  refreshOutlineActive(pane);
  // Only forward to chat when AI panel is open
  const app = document.getElementById('app');
  if (app?.classList.contains('ai-panel-open')) {
    updateSelectedContext(selectedText);
  }
}

// ── File handling ──────────────────────────────────────────
async function handleFileSelect(path) {
  try {
    // Images can't be loaded as text — open them in the pan/zoom viewer.
    if (isImagePath(path)) {
      // Open images as a read-only viewer tab (not as editable text).
      openTab(path, '', { kind: 'image' });
      highlightFile(path);
      if (currentViewMode() === 'preview') setViewMode('split');
      return;
    }
    const existed = getTabByPath(path);
    const content = await backend.readFile(path);
    const tab = openTab(path, content);
    // Establish the conflict-detection baseline only for a freshly loaded tab.
    if (!existed && tab) await markTabSynced(tab.id, content);
    highlightFile(path);
  } catch (e) {
    console.error('Failed to open file:', e);
    showToast(`ファイルを開けませんでした: ${e?.message || e}`, { type: 'error', duration: 6000 });
  }
}

/**
 * Open a file linked from the preview (GitHub-style browsing between files).
 * Text files land in a tab; anything unreadable as text (PDF, office docs, a
 * directory) is handed to the OS default application. `hash` scrolls the newly
 * rendered preview to the matching heading anchor.
 * @param {{path: string, hash: string}} target
 */
async function handlePreviewFileLink(target) {
  if (!target || !target.path) return;
  const { path, hash } = target;

  if (isImagePath(path)) {
    openTab(path, '', { kind: 'image' });
    highlightFile(path);
    if (currentViewMode() === 'preview') setViewMode('split');
    return;
  }

  let content;
  try {
    content = await backend.readFile(path);
  } catch (e) {
    // Not readable as UTF-8 text (binary, directory, or missing) - let the OS
    // decide what to do with it. A genuinely missing path fails here too and
    // surfaces as a toast.
    const opened = await openWithDefaultApp(path);
    if (!opened) {
      console.error('Failed to open linked file:', e);
      showToast(`リンク先を開けませんでした: ${path}`, { type: 'error', duration: 6000 });
    }
    return;
  }

  const existed = getTabByPath(path);
  const tab = openTab(path, content);
  if (!existed && tab) await markTabSynced(tab.id, content);
  highlightFile(path);
  if (hash) scrollPreviewToAnchor(hash);
}

/** Open a path with the OS default application. Returns false on failure. */
async function openWithDefaultApp(path) {
  if (!isLocalTauri()) return false;
  try {
    const { openPath: openWithOs } = await import('@tauri-apps/plugin-opener');
    await openWithOs(path);
    return true;
  } catch (e) {
    console.error('openPath failed:', e);
    return false;
  }
}

/**
 * Scroll the active pane's preview to an anchor id. The preview for a freshly
 * opened tab renders asynchronously, so retry for a short while before giving
 * up rather than scrolling an empty container.
 */
function scrollPreviewToAnchor(hash, attempt = 0) {
  const pane = getActivePane();
  const container = pane && pane.previewContainer;
  if (container && scrollToAnchor(container, hash)) return;
  if (attempt >= 10) return;
  setTimeout(() => scrollPreviewToAnchor(hash, attempt + 1), 50);
}

// ── Right-click context menus ──────────────────────────────

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('コピーしました', { duration: 1500 });
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('コピーしました', { duration: 1500 });
    } catch {
      showToast('コピーに失敗しました', { type: 'error' });
    }
  }
}

/** Path separator matching the given path's style (Windows vs POSIX). */
function joinPath(dir, name) {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return `${dir.replace(/[/\\]+$/, '')}${sep}${name}`;
}

function toRelative(path) {
  if (!vaultPath || !path) return path;
  const base = vaultPath.replace(/[/\\]+$/, '');
  if (path.startsWith(base)) return path.slice(base.length).replace(/^[/\\]+/, '') || path;
  return path;
}

async function revealInFileManager(path) {
  if (!isLocalTauri()) return;
  try {
    const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
    await revealItemInDir(path);
  } catch (e) {
    console.error('Reveal failed:', e);
    showToast(`ファイルマネージャで表示に失敗: ${e?.message || e}`, { type: 'error' });
  }
}

async function refreshTree() {
  if (!vaultPath) return;
  try {
    const tree = await backend.readDirTree(vaultPath, getShowAllFiles());
    loadDirectory(tree);
  } catch (e) {
    console.error('Failed to refresh tree:', e);
  }
}

async function doNewFile(entry) {
  const dir = entry.isDir ? entry.path : dirnameOf(entry.path);
  const name = await promptDialog('新規ファイル名', 'untitled.md', '作成');
  if (!name) return;
  const newPath = joinPath(dir, name);
  try {
    await backend.createFile(newPath);
    await refreshTree();
    await handleFileSelect(newPath);
  } catch (e) {
    showToast(`作成に失敗: ${e?.message || e}`, { type: 'error' });
  }
}

async function doNewFolder(entry) {
  const dir = entry.isDir ? entry.path : dirnameOf(entry.path);
  const name = await promptDialog('新規フォルダ名', 'new-folder', '作成');
  if (!name) return;
  try {
    await backend.createDirectory(joinPath(dir, name));
    await refreshTree();
  } catch (e) {
    showToast(`作成に失敗: ${e?.message || e}`, { type: 'error' });
  }
}

async function doRename(entry) {
  const name = await promptDialog('新しい名前', entry.name, '変更');
  if (!name || name === entry.name) return;
  const newPath = joinPath(dirnameOf(entry.path), name);
  try {
    await backend.renamePath(entry.path, newPath);
    const tab = getAllTabs().find((t) => t.path === entry.path);
    if (tab) updateTabPath(tab.id, newPath);
    await refreshTree();
  } catch (e) {
    showToast(`名前変更に失敗: ${e?.message || e}`, { type: 'error' });
  }
}

async function doDelete(entry) {
  const ok = await confirmDialog(`「${entry.name}」をゴミ箱に移動しますか？`, {
    okLabel: '削除',
    danger: true,
  });
  if (!ok) return;
  try {
    await backend.deletePath(entry.path);
    const tab = getAllTabs().find((t) => t.path === entry.path);
    if (tab) closeTab(tab.id);
    await refreshTree();
  } catch (e) {
    showToast(`削除に失敗: ${e?.message || e}`, { type: 'error' });
  }
}

function openInNewWindow(path) {
  backend.newWindow(path).catch((e) => {
    showToast(`ウィンドウを開けませんでした: ${e?.message || e}`, { type: 'error' });
  });
}

function handleFileContextMenu(entry, x, y) {
  const items = [];
  if (!entry.isDir) {
    items.push({ label: '開く', action: () => handleFileSelect(entry.path) });
    if (isLocalTauri()) {
      items.push({ label: '新しいウィンドウで開く', action: () => openInNewWindow(entry.path) });
    }
  }
  items.push(
    { label: 'パスをコピー', action: () => copyText(entry.path) },
    { label: '相対パスをコピー', action: () => copyText(toRelative(entry.path)) },
    { label: 'ファイル名をコピー', action: () => copyText(entry.name) },
    { separator: true },
    { label: 'ファイルマネージャで表示', action: () => revealInFileManager(entry.path) },
    { separator: true },
    { label: '新規ファイル…', action: () => doNewFile(entry) },
    { label: '新規フォルダ…', action: () => doNewFolder(entry) },
    { label: '名前を変更…', action: () => doRename(entry) },
    { label: '削除（ゴミ箱へ）', danger: true, action: () => doDelete(entry) },
  );
  showMenu(x, y, items);
}

function handleTabContextMenu(tabId, x, y) {
  const tab = getAllTabs().find((t) => t.id === tabId);
  if (!tab) return;
  const items = [];
  // Only text tabs have editable content worth copying (image viewers don't).
  if (tab.kind !== 'image') {
    items.push({ label: 'タブを複製', action: () => duplicateTab(tabId) }, { separator: true });
  }
  items.push(
    { label: '閉じる', action: () => closeTab(tabId) },
    { label: '他のタブを閉じる', action: () => closeOtherTabs(tabId) },
    { label: '右側のタブを閉じる', action: () => closeTabsToRight(tabId) },
    { label: 'すべて閉じる', action: () => closeAllTabs() },
  );
  if (tab.path) {
    items.push({ separator: true });
    if (isLocalTauri()) {
      items.push({ label: '新しいウィンドウで開く', action: () => openInNewWindow(tab.path) });
    }
    items.push(
      { label: 'このファイルの場所を開く', action: () => revealFileDir(tab.path) },
      { label: 'パスをコピー', action: () => copyText(tab.path) },
      { label: 'ファイル名をコピー', action: () => copyText(getFilename(tab.path)) },
      { separator: true },
      { label: 'ファイルマネージャで表示', action: () => revealInFileManager(tab.path) },
    );
  }
  showMenu(x, y, items);
}

/**
 * Open a path, auto-detecting whether it is a folder (→ load as vault) or a
 * file (→ open in a tab). Resolves to `true` on success, `false` if the path
 * could not be opened as either (e.g. it does not exist). Callers that don't
 * care about the outcome can ignore the return value.
 */
async function openPath(path) {
  // `fude ssh://host/path` (Tana hands a remote file over this way): open it
  // over ssh, so saving writes back to the host instead of a local copy.
  const spec = remoteSpecFromLaunch(path);
  if (spec) {
    if (spec.error) {
      showToast(spec.error, { type: 'error' });
      return false;
    }
    await openRemoteSpec(spec);
    return true;
  }
  try {
    const tree = await backend.readDirTree(path, getShowAllFiles());
    setVaultPath(path);
    loadDirectory(tree);
    watchVault(vaultPath);
    return true;
  } catch {
    try {
      const existed = getTabByPath(path);
      const content = await backend.readFile(path);
      const tab = openTab(path, content);
      if (!existed && tab) await markTabSynced(tab.id, content);
      return true;
    } catch (e) {
      console.error('Failed to open path:', e);
      return false;
    }
  }
}

/**
 * Locate `filePath` in the file-tree pane. A file already under the loaded
 * tree root is only expanded and scrolled to; a file outside it re-roots the
 * tree at its own folder. Reveals the sidebar if it was collapsed, and is a
 * no-op (with a toast) for tabs that have never been saved.
 */
async function revealFileDir(filePath) {
  const { action, dir } = resolveRevealDir(filePath, vaultPath);
  if (action === 'none') {
    showToast('保存済みのファイルを開いてから実行してください', { type: 'error' });
    return;
  }

  showSidebar();
  if (action === 'reveal') {
    // Already inside the tree — keep the wider view and just point at the file.
    // A miss means the tree predates the file (or a filter hid it): refresh once.
    if (!highlightFile(filePath, { scroll: true })) {
      await refreshTree();
      if (!highlightFile(filePath, { scroll: true })) {
        showToast('ファイラにこのファイルが見つかりません（設定の「全ファイル表示」を確認）', {
          duration: 6000,
        });
      }
    }
    return;
  }

  try {
    const tree = await backend.readDirTree(dir, getShowAllFiles());
    setVaultPath(dir);
    loadDirectory(tree);
    highlightFile(filePath, { scroll: true });
    watchVault(vaultPath);
    scheduleSessionSave();
  } catch (e) {
    console.error('Failed to open file directory:', e);
    showToast(`フォルダを開けませんでした: ${e?.message || e}`, { type: 'error', duration: 8000 });
  }
}

/**
 * Sidebar "up" button / menu: re-root the file tree at the parent of the open
 * folder. The folder we came from stays expanded so the view is not lost.
 */
/** How to reach the machine the remote folder `path` is on (see remoteReach). */
async function reachFor(path) {
  let connections = [];
  try {
    connections = await backend.remoteConnections();
  } catch {
    /* fall back to the name the folder carries */
  }
  return remoteReach(path, connections);
}

/** The remote view, started on the machine whose folder the filer shows. */
async function handleRemoteOpenElsewhere(path = vaultPath) {
  const parts = splitRemotePath(path);
  if (!parts) return;
  const reach = await reachFor(path);
  const dir = parts.path.endsWith('/') ? parts.path : `${parts.path}/`;
  openRemoteView({ ...reach, path: dir });
}

/** "Up" while the filer shows a remote folder: its parent, on that machine. */
async function handleRemoteGoUp() {
  const parent = remoteParent(vaultPath);
  if (!parent) {
    showToast('これより上のフォルダはありません');
    return;
  }
  // A connection that already serves the parent can simply show it.
  try {
    const tree = await backend.readDirTree(parent, getShowAllFiles());
    setVaultPath(parent);
    loadDirectory(tree);
    const tab = getActiveTab();
    if (tab && tab.path) highlightFile(tab.path);
    watchVault(vaultPath);
    scheduleSessionSave();
    return;
  } catch {
    /* outside what is served: open it over there, below */
  }
  const reach = await reachFor(vaultPath);
  const where = splitRemotePath(parent).path;
  const label =
    reach.kind === 'wsl' ? `WSL${reach.distro ? `（${reach.distro}）` : ''}` : reach.host;
  showToast(`${label}: ${where} を開いています…`);
  try {
    // The far side then asks this window to show the folder, as any open does.
    const res =
      reach.kind === 'wsl'
        ? await backend.wslOpen(reach.distro, where)
        : await backend.remoteOpen(reach.host, where);
    if (res?.ok) return;
    const why = String(res?.log || '').split('\n')[0];
    showToast(`上のフォルダを開けませんでした${why ? `: ${why}` : ''}`, {
      type: 'error',
      duration: 8000,
    });
  } catch (e) {
    showToast(`上のフォルダを開けませんでした: ${e?.message || e}`, {
      type: 'error',
      duration: 8000,
    });
  }
  // Let the user say how to get there (the name may not be an ssh host).
  if (!reach.known) openRemoteView({ ...reach, path: where });
}

async function handleFilerGoUp() {
  if (!vaultPath) {
    showToast('フォルダを開いてから実行してください', { type: 'error' });
    return;
  }
  if (isRemotePath(vaultPath)) {
    await handleRemoteGoUp();
    return;
  }
  const parent = parentDir(vaultPath);
  if (!parent) {
    showToast('これより上のフォルダはありません');
    return;
  }
  const from = vaultPath.length > 1 ? vaultPath.replace(/[/\\]+$/, '') : vaultPath;
  try {
    const tree = await backend.readDirTree(parent, getShowAllFiles());
    expandDir(from);
    setVaultPath(parent);
    loadDirectory(tree);
    const tab = getActiveTab();
    if (tab && tab.path) highlightFile(tab.path);
    watchVault(vaultPath);
    scheduleSessionSave();
  } catch (e) {
    console.error('Failed to open parent directory:', e);
    showToast(`上のフォルダを開けませんでした: ${e?.message || e}`, {
      type: 'error',
      duration: 8000,
    });
  }
}

/** Ctrl+Shift+U / menu: reveal the active tab's folder in the file tree. */
function handleRevealActiveFileDir() {
  const tab = getActiveTab();
  return revealFileDir(tab && tab.path);
}

// ── Go to path (open a file or folder by typing its path) ──
async function handleGoToPath() {
  // A one-line remote place on the clipboard (an AI's output, say) is put in
  // the field so that Enter opens it; otherwise start from the open folder.
  const clip = await Promise.race([
    Promise.resolve()
      .then(() => navigator.clipboard.readText())
      .catch(() => ''),
    new Promise((resolve) => setTimeout(() => resolve(''), 300)),
  ]);
  const raw = await promptDialog(
    '開くパスを入力（ファイル / フォルダ。ssh://ホスト/パス・ホスト:/パス も可）',
    prefillFromClipboard(clip) || vaultPath || '',
    '開く',
  );
  if (raw == null) return; // cancelled
  const spec = parseRemoteSpec(raw);
  if (spec) {
    if (spec.error) showToast(spec.error, { type: 'error', duration: 6000 });
    else await openRemoteSpec(spec);
    return;
  }
  let home;
  try {
    home = await backend.getOpenDir();
  } catch {
    home = '';
  }
  const path = normalizeInputPath(raw, home);
  if (!path) return;
  const ok = await openPath(path);
  if (ok) {
    scheduleSessionSave();
  } else {
    showToast(`開けませんでした: ${path}`, { type: 'error', duration: 6000 });
  }
}

/**
 * Open a remote place read by parseRemoteSpec (a file or a folder) the way
 * the remote view does: Fude starts the host's fude-cli over ssh itself.
 */
async function openRemoteSpec({ host, path }) {
  const where = `${host}:${path || '~'}`;
  if (!isLocalTauri()) {
    showToast('リモートを開くのはデスクトップ版だけです', { type: 'error' });
    return;
  }
  showToast(`${where} を開いています…`);
  try {
    const res = await backend.remoteOpen(host, path || '~');
    if (!res?.ok) {
      const why = String(res?.log || '')
        .trim()
        .split('\n')
        .pop();
      showToast(`開けませんでした: ${where}${why ? `（${why}）` : ''}`, {
        type: 'error',
        duration: 8000,
      });
    }
  } catch (e) {
    showToast(`開けませんでした: ${where}（${e?.message || e}）`, {
      type: 'error',
      duration: 8000,
    });
  }
}

// ── Print (preview / editor) ───────────────────────────────
let _printer = null;
async function getPrinter() {
  if (_printer) return _printer;
  const [{ createPrinter }, { highlightCode }] = await Promise.all([
    import('./features/print/print.js'),
    import('./core/code-highlight.js'),
  ]);
  _printer = createPrinter({
    renderPreview,
    highlightCode,
    dirname: dirnameOf,
    onError: (m) => showToast(m, { type: 'error', duration: 6000 }),
    cssHref: 'style.css',
  });
  return _printer;
}

/**
 * Print the active document.
 * @param {'preview'|'editor'} kind
 */
async function runPrint(kind) {
  const tab = getActiveTab();
  if (!tab) return;
  try {
    const printer = await getPrinter();
    if (kind === 'editor') await printer.printEditor(tab);
    else await printer.printPreview(tab);
  } catch (e) {
    console.error('Print failed:', e);
    showToast(`印刷に失敗しました: ${e?.message || e}`, { type: 'error', duration: 6000 });
  }
}

/** Ctrl+P: print what the current view shows (editor-only → source, else preview). */
function printActive() {
  return runPrint(currentViewMode() === 'editor' ? 'editor' : 'preview');
}

/** Render an image file into a pane's main area as a pan/zoom viewer. */
function renderImageTab(pane, tab) {
  if (pane.previewContainer) pane.previewContainer.innerHTML = '';
  const container = pane.editorContainer;
  if (!container) return;
  container.innerHTML = '';
  const holder = document.createElement('div');
  holder.className = 'puml-diagram image-view';
  const img = document.createElement('img');
  if (isLocalTauri() && !isRemotePath(tab.path)) {
    img.src = convertFileSrc(tab.path);
  } else {
    // Browser mode: fetch through the authenticated API (see local-image.js).
    // A remote tab's image comes from its agent the same way.
    img.src = PLACEHOLDER_SRC;
    localImageUrl(tab.path)
      .then((url) => {
        if (img.isConnected) img.src = url;
      })
      .catch((e) => {
        console.warn('Failed to load image:', tab.path, e);
        showToast(`画像を読み込めませんでした: ${tab.path}`, { type: 'error', duration: 6000 });
      });
  }
  img.alt = tab.name || '';
  img.draggable = false;
  holder.appendChild(img);
  container.appendChild(holder);
  // Enable pan/zoom once the image has dimensions (and immediately, idempotently).
  attachPanZoom(holder);
  img.addEventListener('load', () => attachPanZoom(holder), { once: true });
}

// ── Tab change handler ─────────────────────────────────────
function handleTabChange(tab) {
  // The active tab has already changed, so an edit still open in the preview
  // belongs to the previous document and can't be applied here; it is closed
  // and its text kept (see keepUnappliedEdit). Paths that switch tabs on
  // purpose commit it before switching.
  cancelInlineEdit();

  // タブの切替・開閉のたびに下部のパス表示を合わせる（pane の有無に依らず先に反映）
  statusBar.render(tab ? tab.path : null);

  const pane = getActivePane();
  if (!pane) return;

  const editorContainer = pane.editorContainer;
  const previewContainer = pane.previewContainer;

  if (!tab) {
    if (editorContainer) {
      editorContainer.innerHTML = emptyStateHtml();
    }
    if (previewContainer) previewContainer.innerHTML = '';
    pane.editorView = null;
    pane.filePath = null;
    pane.content = '';
    clearOutline();
    return;
  }

  // Image tabs are a read-only viewer, not a text editor.
  if (tab.kind === 'image') {
    renderImageTab(pane, tab);
    pane.viewMode = getTabViewMode(tab.id);
    pane.filePath = tab.path;
    pane.content = '';
    pane.editorView = null;
    if (tab.path) highlightFile(tab.path);
    clearOutline();
    applyViewMode();
    scheduleSessionSave();
    return;
  }

  // Create a new editor in the active pane (pass the path so source code mode
  // can pick the right language).
  const view = createEditorInPane(pane, tab.content, { filePath: tab.path });

  // Update pane file tracking
  pane.filePath = tab.path;
  pane.content = tab.content;
  pane.dirty = tab.dirty;

  // Source code mode: a Markdown preview of source code is meaningless, so force
  // this tab to editor-only on open. The user can still switch views manually.
  if (shouldOpenAsCode(tab.path, sourceCodeModeEnabled) && getTabViewMode(tab.id) !== 'editor') {
    setTabViewMode(tab.id, 'editor');
  }
  // The pane takes on the layout last used for this file (the per-tab memory);
  // after that it is the pane's own, independent of other panes.
  pane.viewMode = getTabViewMode(tab.id);

  // Apply vim mode
  reapplyMode();

  // Apply this tab's view mode FIRST (sets pane classes / editor width and
  // renders preview). Scroll geometry depends on the editor width (line wrap),
  // so the width must be settled before we restore the scroll position.
  applyViewMode();

  // Restore cursor immediately; restore scroll after the layout reflow that the
  // view-mode (width) change above triggers, otherwise a line-based scroll is
  // computed against the wrong width and the view lands on a different line.
  if (tab.cursor) setCursor(view, tab.cursor.from || 0, tab.cursor.to || 0);
  // The preview container is shared by all tabs in this pane, so it still
  // holds the previous tab's scrollTop. Put back this tab's own position.
  // Claiming 'editor' as the sync source keeps the resulting scroll event from
  // dragging the editor along; in split mode the editor restore below then
  // re-syncs the preview to the restored line anyway.
  if (pane.previewContainer) {
    recordScrollSync('editor');
    pane.previewContainer.scrollTop = tab.previewScrollTop || 0;
  }
  if (tab.scroll && view) {
    const scroll = tab.scroll;
    requestAnimationFrame(() => setScroll(view, scroll));
  }

  if (tab.path) highlightFile(tab.path);

  // Update AI doc context
  updateDocContext(tab.path, tab.content);

  // Refresh outline for the newly active document and highlight the section
  // at the restored cursor (or, in preview-only mode, the preview top).
  updateOutline(tab.content);
  refreshOutlineActive();

  // Focus the active pane after a tab switch (preview container in
  // preview-only mode, editor otherwise).
  focusActivePaneForMode();

  // Save session on tab change
  scheduleSessionSave();
}

// ── File watching / reload ─────────────────────────────────

function handleTabPathChange(change) {
  const { oldPath, newPath } = change;
  waitTracker.onPathChange(change);
  if (oldPath) {
    // Only unwatch if no other tab still references this path.
    const stillOpen = getAllTabs().some((t) => t.path === oldPath);
    if (!stillOpen) unwatchFile(oldPath);
  }
  if (newPath) {
    const others = getAllTabs().filter((t) => t.path === newPath);
    if (others.length <= 1) watchFile(newPath);
  }
  // 名前を付けて保存・リネームでパスが変わったら表示も追随させる
  updateStatusBar();
}

function getFilename(p) {
  return p.split('/').pop().split('\\').pop();
}

function applyReloadToAllPanes(path, content, tabId) {
  // Update editor content in every pane displaying this path
  const allPanes = panesModule.getAllPanes();
  for (const p of allPanes) {
    if (p.filePath === path && p.editorView) {
      // setContentFromDisk also handles cursor + scroll restoration
      setContentFromDisk(p.editorView, content);
      p.content = content;
      // Drop any render queued from typing before the reload landed. Without
      // this, that job would fire afterwards and repaint the preview with the
      // pre-reload text, leaving it disagreeing with the editor.
      previewScheduler.cancel(p);
      // Re-render preview if visible
      const mode = paneViewMode(p);
      if ((mode === 'split' || mode === 'preview') && p.previewContainer) {
        const basePath = dirnameOf(path);
        renderPreview(content, basePath, p.previewContainer, path);
      }
    }
  }
  updateTabContent(tabId, content);
  markClean(tabId);
  // Editor now matches disk → refresh the baseline for conflict detection.
  markTabSynced(tabId, content);
  updateDocContext(path, content);

  // The disk-reload transaction is annotated so the editor's onChange never
  // fires, so scheduleOutlineUpdate is bypassed too. Refresh the outline here
  // when the reloaded file is the one the outline is showing (the active tab),
  // otherwise the heading list goes stale after an external change.
  const activeTab = getActiveTab();
  if (activeTab && activeTab.path === path) updateOutline(content);
}

async function handleExternalFileChange(path) {
  const tab = getAllTabs().find((t) => t.path === path);
  if (!tab) return;

  let diskContent = null;
  try {
    diskContent = await backend.readFile(path);
  } catch (e) {
    // Gone or unreadable: nothing to compare. A dirty tab still gets the
    // banner (its reload reports the failure); a clean one has nothing to load.
    if (!tab.dirty) {
      console.error('Auto-reload failed:', e);
      return;
    }
  }

  // The echo of our own save (the watcher could not tell it was ours, or its
  // report beat the save's reply): the disk holds what we have, so there is
  // nothing to reload and nothing to warn about.
  if (diskContent !== null) {
    const echo = isOwnWriteEcho({
      diskContent,
      diskHash: await sha256Hex(diskContent),
      syncedHash: getTabDiskHash(tab.id),
      editorContent: tab.content,
      writingContents: contentsBeingWritten(path),
    });
    if (echo) return;
  }

  if (tab.dirty) {
    showReloadBanner(
      `"${getFilename(path)}" が外部で変更されました。未保存の変更を破棄して再読込しますか？`,
      async () => {
        const content = await reloadFromDisk(path, null);
        if (content !== null) applyReloadToAllPanes(path, content, tab.id);
      },
    );
    return;
  }

  applyReloadToAllPanes(path, diskContent, tab.id);
}

async function manualReload() {
  const tab = getActiveTab();
  if (!tab || !tab.path) return;

  const doReload = async () => {
    try {
      const content = await backend.readFile(tab.path);
      applyReloadToAllPanes(tab.path, content, tab.id);
      dismissReloadBanner();
    } catch (e) {
      console.error('Manual reload failed:', e);
    }
  };

  if (tab.dirty) {
    showConfirmDialog(
      `"${getFilename(tab.path)}" には未保存の変更があります。破棄して再読込しますか？`,
      doReload,
      '再読込',
    );
  } else {
    await doReload();
  }
}

// ── View mode ──────────────────────────────────────────────
// Each pane reflects the view mode of the tab it currently displays, so
// switching tabs (or focusing a different pane) shows that file's own layout.
/**
 * ボタンに表示モードを反映する。タブバーのボタンはアクティブなペインの、
 * 各ペインのボタンはそのペインのモードを示す（aria-pressed で支援技術にも伝える）。
 */
function syncViewModeButtons() {
  markViewModeButtons(document.getElementById('view-mode-switch'), currentViewMode());
  const template = document.getElementById('view-mode-switch');
  for (const p of panesModule.getAllPanes()) {
    const controls = ensurePaneViewControls(p.element, template, (mode) => setViewMode(mode, p));
    markViewModeButtons(controls, paneViewMode(p));
  }
}

function applyViewMode() {
  syncViewModeButtons();
  const allPanes = panesModule.getAllPanes();
  for (const p of allPanes) {
    const mode = paneViewMode(p);
    p.element.classList.remove('view-split', 'view-preview');
    if (mode === 'split') p.element.classList.add('view-split');
    else if (mode === 'preview') p.element.classList.add('view-preview');
    // 'editor' => no class (editor-only).

    if ((mode === 'split' || mode === 'preview') && p.previewContainer) {
      const tab = p.filePath ? getAllTabs().find((t) => t.path === p.filePath) : getActiveTab();
      if (tab) {
        // This renders the pane from scratch, so a queued render would only
        // repeat the work — and after a tab switch it would carry the
        // previous tab's text.
        previewScheduler.cancel(p);
        const basePath = dirnameOf(tab.path);
        renderPreview(tab.content, basePath, p.previewContainer, tab.path);
      }
    }
  }
}

/**
 * Switch one pane's view mode (the active pane unless given). Only that pane
 * changes, even when another pane shows the same file.
 */
function setViewMode(mode, pane = getActivePane()) {
  if (pane) {
    pane.viewMode = mode;
    // Remember it for the file too, so switching back to this tab later opens
    // it the same way. Other panes keep their own mode (pane.viewMode).
    const tab = pane.filePath ? getAllTabs().find((t) => t.path === pane.filePath) : null;
    if (tab) setTabViewMode(tab.id, mode);
  }
  // Remember the most recently chosen mode as the default for new tabs.
  defaultViewMode = mode;
  applyViewMode();
  // Mode decides what the outline follows (cursor vs preview top).
  refreshOutlineActive(pane);

  // Move focus to whichever half the new mode leaves visible, so the keymap
  // that mode implies (preview j/k/gg, editor Vim/Emacs) keeps working.
  const target = focusTargetForViewMode(mode, paneFocusLocation(pane));
  if (target === 'preview' && pane && pane.previewContainer)
    pane.previewContainer.focus({ preventScroll: true });
  else if (target === 'editor') focusActiveEditor();

  scheduleSessionSave();
}

// ── Recovery dialog ────────────────────────────────────────
function showRecoveryDialog(fileNames, onRecover, onDiscard) {
  const overlay = document.createElement('div');
  overlay.className = 'settings-overlay';
  overlay.innerHTML = `
    <div class="settings-panel" style="width:400px">
      <div class="settings-body" style="padding:20px">
        <p style="margin-bottom:8px;color:var(--fg-primary);font-weight:600">未保存の編集が見つかりました</p>
        <p style="margin-bottom:16px;color:var(--fg-secondary);font-size:13px">${fileNames}</p>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn-discard" style="padding:6px 16px;background:var(--bg-tertiary);color:var(--fg-primary);border:1px solid var(--border);border-radius:4px;cursor:pointer">破棄</button>
          <button class="btn-recover" style="padding:6px 16px;background:var(--fg-accent);color:#fff;border:none;border-radius:4px;cursor:pointer">復元</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  overlay.querySelector('.btn-discard').addEventListener('click', () => {
    overlay.remove();
    if (onDiscard) onDiscard();
  });
  overlay.querySelector('.btn-recover').addEventListener('click', () => {
    overlay.remove();
    if (onRecover) onRecover();
  });
}

// ── Close app dialog ───────────────────────────────────────
function showConfirmDialog(message, onConfirm, confirmLabel = '実行') {
  const overlay = document.createElement('div');
  overlay.className = 'settings-overlay';
  overlay.innerHTML = `
    <div class="settings-panel" style="width:400px">
      <div class="settings-body" style="padding:20px">
        <p style="margin-bottom:16px;color:var(--fg-primary)"></p>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn-cancel" style="padding:6px 16px;background:var(--bg-tertiary);color:var(--fg-primary);border:1px solid var(--border);border-radius:4px;cursor:pointer">キャンセル</button>
          <button class="btn-confirm" style="padding:6px 16px;background:#d32f2f;color:#fff;border:none;border-radius:4px;cursor:pointer"></button>
        </div>
      </div>
    </div>
  `;
  overlay.querySelector('p').textContent = message;
  overlay.querySelector('.btn-confirm').textContent = confirmLabel;
  document.body.appendChild(overlay);

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const confirm = () => {
    close();
    onConfirm();
  };
  const onKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      confirm();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);

  overlay.querySelector('.btn-cancel').addEventListener('click', close);
  overlay.querySelector('.btn-confirm').addEventListener('click', confirm);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  overlay.querySelector('.btn-confirm').focus();
}

function showCloseAppDialog(onConfirm) {
  const dirtyTabs = getAllTabs().filter((t) => t.dirty);
  const names = dirtyTabs.map((t) => (t.path ? t.path.split('/').pop() : 'Untitled')).join(', ');
  const overlay = document.createElement('div');
  overlay.className = 'settings-overlay';
  overlay.innerHTML = `
    <div class="settings-panel" style="width:400px">
      <div class="settings-body" style="padding:20px">
        <p style="margin-bottom:8px;color:var(--fg-primary);font-weight:600">未保存のファイルがあります</p>
        <p style="margin-bottom:16px;color:var(--fg-secondary);font-size:13px">${names}</p>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn-cancel" style="padding:6px 16px;background:var(--bg-tertiary);color:var(--fg-primary);border:1px solid var(--border);border-radius:4px;cursor:pointer">キャンセル</button>
          <button class="btn-confirm" style="padding:6px 16px;background:#d32f2f;color:#fff;border:none;border-radius:4px;cursor:pointer">保存せず終了</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const confirm = () => {
    close();
    onConfirm();
  };
  const onKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      confirm();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);

  overlay.querySelector('.btn-cancel').addEventListener('click', close);
  overlay.querySelector('.btn-confirm').addEventListener('click', confirm);

  overlay.querySelector('.btn-confirm').focus();
}

// ── Session save ───────────────────────────────────────────
// ── Menu bar ───────────────────────────────────────────────
/**
 * Build the menu bar definition. Every item delegates to an existing action so
 * the menu and the keyboard shortcuts stay in sync. Editor commands receive the
 * active view; they no-op when there's no editor.
 */
function buildMenuDefinition() {
  const withView = (fn) => () => {
    const v = currentView();
    if (v) fn(v);
  };
  return [
    {
      label: 'ファイル(F)',
      accessKey: 'F',
      items: [
        { label: '新規タブ', shortcut: 'Ctrl+Shift+T', action: () => openTab(null, '') },
        // Desktop-only: both need the native window/opener plugins, so in
        // browser mode they would be menu entries that quietly do nothing.
        ...(isLocalTauri()
          ? [
              {
                label: '新しいウィンドウ',
                shortcut: 'Ctrl+Shift+N',
                action: () => backend.newWindow(null),
              },
            ]
          : []),
        { label: 'ファイルを開く', shortcut: 'Ctrl+O', action: handleOpenFile },
        { label: 'フォルダを開く', shortcut: 'Ctrl+Shift+O', action: handleOpenFolder },
        { label: 'パスを開く', shortcut: 'Ctrl+Shift+P', action: handleGoToPath },
        { label: 'ワークスペース…', action: handleWorkspaces },
        { label: 'ファイラを一つ上のフォルダへ', action: handleFilerGoUp },
        ...(isLocalTauri()
          ? [
              {
                label: 'このファイルの場所を開く',
                shortcut: 'Ctrl+Shift+U',
                action: handleRevealActiveFileDir,
              },
              { label: 'リモート接続…', shortcut: 'Ctrl+Shift+X', action: () => openRemoteView() },
            ]
          : []),
        { separator: true },
        { label: '保存', shortcut: 'Ctrl+S', action: () => performSave({}) },
        {
          label: '名前を付けて保存',
          shortcut: 'Ctrl+Shift+S',
          action: () => performSave({ forceDialog: true }),
        },
        { label: '再読込', shortcut: 'Ctrl+Shift+R', action: manualReload },
        { separator: true },
        { label: '印刷（プレビュー）', shortcut: 'Ctrl+P', action: () => runPrint('preview') },
        { label: '印刷（エディタ）', action: () => runPrint('editor') },
        { separator: true },
        { label: '閉じる', shortcut: 'Ctrl+Shift+W', action: smartClose },
      ],
    },
    {
      label: '編集(E)',
      accessKey: 'E',
      items: [
        { label: '太字', shortcut: 'Ctrl+B', action: withView(toggleBold) },
        { label: '箇条書き', shortcut: 'Ctrl+Shift+8', action: withView(toggleBullet) },
        { label: '番号付きリスト', shortcut: 'Ctrl+Shift+7', action: withView(toggleNumbered) },
        { separator: true },
        { label: '検索・置換', shortcut: 'Ctrl+F', action: withView(openSearch) },
      ],
    },
    {
      label: '挿入(I)',
      accessKey: 'I',
      items: [
        { label: '表…', shortcut: 'Ctrl+Shift+G', action: openTableGridPicker },
        { label: '選択範囲を表に変換', action: convertSelectionToTableAction },
      ],
    },
    {
      label: '表示(V)',
      accessKey: 'V',
      items: [
        { label: 'エディタのみ', shortcut: 'Ctrl+Shift+J', action: () => setViewMode('editor') },
        { label: '分割', shortcut: 'Ctrl+Shift+K', action: () => setViewMode('split') },
        { label: 'プレビューのみ', shortcut: 'Ctrl+Shift+L', action: () => setViewMode('preview') },
        { separator: true },
        { label: '縦分割', shortcut: 'Ctrl+Shift+D', action: splitVertical },
        { label: '横分割', shortcut: 'Ctrl+Shift+H', action: splitHorizontal },
        { separator: true },
        { label: 'サイドバー表示切替', action: toggleSidebarAndSave },
        {
          label: '文字を拡大',
          shortcut: 'Ctrl++',
          action: () => setFontSize(Math.min(32, getFontSize() + 1)),
        },
        {
          label: '文字を縮小',
          shortcut: 'Ctrl+-',
          action: () => setFontSize(Math.max(10, getFontSize() - 1)),
        },
      ],
    },
    {
      label: 'AI(A)',
      accessKey: 'A',
      items: [
        { label: 'AIチャット', shortcut: 'Ctrl+Shift+I', action: () => toggleAIPanel() },
        {
          label: 'AIコンポーザー',
          shortcut: 'Ctrl+Shift+C',
          action: withView(openComposerForView),
        },
      ],
    },
    {
      label: 'ヘルプ(H)',
      accessKey: 'H',
      items: [
        { label: '設定', shortcut: 'Ctrl+,', action: openSettings },
        { label: 'モード切替', shortcut: 'Ctrl+Shift+M', action: cycleMode },
        { separator: true },
        {
          label: '更新を確認',
          action: () =>
            checkForUpdates({ manual: true, notify: (msg, type) => showToast(msg, { type }) }),
        },
        { label: 'ヘルプ', shortcut: 'Ctrl+?', action: openHelp },
      ],
    },
  ];
}

// ── Table insertion ────────────────────────────────────────
/** Open the grid popover near the caret and insert the chosen table. */
function openTableGridPicker() {
  const view = currentView();
  if (!view) return;
  const coords = view.coordsAtPos(view.state.selection.main.head);
  const x = coords ? coords.left : window.innerWidth / 2;
  const y = coords ? coords.bottom + 4 : window.innerHeight / 2;
  showTableGridPicker(x, y, (rows, cols) => insertTable(view, rows, cols));
}

/** Convert the selected text into a table, telling the user when nothing is selected. */
function convertSelectionToTableAction() {
  const view = currentView();
  if (!view) return;
  if (!convertSelectionToTable(view)) {
    showToast('表に変換する範囲を選択してください', { type: 'info' });
  }
}

/** Insert a blank, aligned table (rows includes the header row) at the cursor. */
function insertTable(view, rows, cols) {
  const text = formatTableText(emptyTableModel(rows - 1, cols));
  const { state } = view;
  const { from, to } = state.selection.main;
  const before = state.sliceDoc(state.doc.lineAt(from).from, from);
  const after = state.sliceDoc(to, state.doc.lineAt(to).to);
  let insert = text;
  let lead = 0;
  if (before.trim() !== '') {
    insert = '\n' + insert;
    lead = 1;
  }
  if (after.trim() !== '') insert = insert + '\n';
  // Place the cursor in the first header cell (after the leading "| ").
  const cursorPos = from + lead + 2;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: cursorPos },
    scrollIntoView: true,
  });
  view.focus();
}

function toggleSidebarAndSave() {
  toggleSidebar();
  scheduleSessionSave();
}

function currentSessionData() {
  return {
    open_tabs: getTabsForSession(),
    active_tab: getActiveTabIndex(),
    vault_path: vaultPath || null,
    view_mode: defaultViewMode,
    sidebar_visible: isSidebarVisible(),
    pane_layout: null,
  };
}

function scheduleSessionSave() {
  // Only the main window owns the global session; additional windows must not
  // overwrite it with their own (transient) state.
  if (!isMainWindow) return;
  scheduleSave(currentSessionData, persistSession);
}

// ── Workspaces ─────────────────────────────────────────────
// Named sessions (see core/workspaces.js). Only the main window has them, as
// it alone owns the session.

// (state declared near the top of the file: workspaceStore, startupDirs, appVersion)

async function loadWorkspaceStore() {
  const legacy = await restoreSession();
  let raw = null;
  try {
    raw = await backend.loadWorkspaces();
  } catch (e) {
    // A damaged workspaces.json: start from the plain session rather than
    // refusing to start. It is rewritten on the next save.
    console.warn('Failed to load workspaces:', e);
  }
  return normalizeStore(raw, legacy);
}

/**
 * Record `session` as the active workspace's and write it out. session.json
 * gets the same (filtered) session, so an older Fude still restores it.
 */
async function persistSession(session) {
  if (!workspaceStore) {
    await backend.saveSession(session);
    return;
  }
  workspaceStore = withSession(workspaceStore, workspaceStore.active, session);
  await backend.saveWorkspaces(workspaceStore);
  await backend.saveSession(activeWorkspace(workspaceStore).session);
}

function planWorkspaceRestore(session) {
  const keep = workspaceStore ? activeWorkspace(workspaceStore).keep : null;
  return planStartup({
    session,
    startup: startupDirs,
    folderWithoutTabs: !!keep && keep.folder && !keep.tabs,
  });
}

/** Open a session's folder and tabs and apply its view mode and sidebar. */
async function applySessionState(session, plan, failedPaths) {
  setVaultPath(plan.vault || ''); // vault が決まるとパス表示が相対に変わる
  defaultViewMode = session.view_mode || 'split';
  applyViewMode();
  if (session.sidebar_visible === false) hideSidebar();
  else showSidebar();

  if (vaultPath) {
    try {
      const tree = await backend.readDirTree(vaultPath, getShowAllFiles());
      loadDirectory(tree);
      watchVault(vaultPath);
    } catch (e) {
      console.warn('Failed to open folder from session:', vaultPath, e);
      failedPaths.push(vaultPath);
    }
  }

  for (const tabInfo of plan.tabs) {
    try {
      const viewMode = tabInfo.view_mode || defaultViewMode;
      if (isImagePath(tabInfo.path)) {
        openTab(tabInfo.path, '', { kind: 'image', viewMode });
        continue;
      }
      const content = await backend.readFile(tabInfo.path);
      const restored = openTab(tabInfo.path, content, { viewMode });
      if (restored) await markTabSynced(restored.id, content);
    } catch (e) {
      console.warn('Failed to reopen tab from session:', tabInfo.path, e);
      failedPaths.push(tabInfo.path);
    }
  }
}

/** Show the active workspace in the window title (default stays unmarked). */
function updateWorkspaceTitle() {
  if (!workspaceStore) return;
  const name = workspaceStore.active;
  const base = appVersion ? `Fude v${appVersion}` : 'Fude';
  const title = name === DEFAULT_WORKSPACE ? base : `${base} — ${name}`;
  document.title = title;
  if (isLocalTauri()) {
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title))
      .catch(() => {});
  }
}

/**
 * Switch to workspace `name`: keep the current workspace's session, close
 * what is open, and restore the other's. Unsaved tabs stop the switch, since
 * closing them would lose the edits.
 * @returns {Promise<boolean>} whether the switch happened
 */
async function switchWorkspace(name) {
  if (!isMainWindow || !workspaceStore || name === workspaceStore.active) return false;
  const block = switchBlockers(getAllTabs());
  if (!block.ok) {
    showToast(
      `未保存のタブがあります（${block.dirty.join(', ')}）。保存してから切り替えてください`,
      {
        type: 'error',
        duration: 8000,
      },
    );
    return false;
  }

  await saveSessionImmediate(currentSessionData(), persistSession);

  closeAllTabs();
  setVaultPath('');
  loadDirectory([]);
  watchVault(null);

  workspaceStore = setActive(workspaceStore, name);
  const session = activeWorkspace(workspaceStore).session;
  const plan = planWorkspaceRestore(session);
  const failedPaths = [];
  if (plan.restoreSession) {
    await applySessionState(session, plan, failedPaths);
  } else {
    defaultViewMode = (session && session.view_mode) || 'split';
    applyViewMode();
    if (plan.vault) await applySessionState(session || {}, plan, failedPaths);
  }
  await saveSessionImmediate(currentSessionData(), persistSession);
  updateWorkspaceTitle();

  const notice = startupNotice({ skipped: plan.skipped, failed: failedPaths });
  if (notice) showToast(notice, { type: 'error', duration: 10000 });
  else showToast(`ワークスペース「${name}」に切り替えました`);
  return true;
}

/** File → ワークスペース…: the dialog edits the store; the app does the switch. */
async function handleWorkspaces() {
  if (!isMainWindow || !workspaceStore) {
    showToast('ワークスペースはメインウィンドウで使えます');
    return;
  }
  // Bring the stored session up to date first, so a keep change filters it.
  workspaceStore = withSession(workspaceStore, workspaceStore.active, currentSessionData());
  const result = await openWorkspaceDialog(workspaceStore);
  if (!result) return;
  // The dialog never removes the active workspace (it has to be switched away
  // from first), so its store is consistent as it stands; a rename of the
  // active one already moved `active` along.
  const { store, switchTo } = result;
  workspaceStore = store;
  await backend
    .saveWorkspaces(workspaceStore)
    .catch((e) => console.warn('Failed to save workspaces:', e));
  updateWorkspaceTitle();
  if (switchTo && switchTo !== workspaceStore.active) await switchWorkspace(switchTo);
}

// ── Refresh sidebar ────────────────────────────────────────
async function refreshSidebar() {
  if (!vaultPath) return;
  try {
    const tree = await backend.readDirTree(vaultPath, getShowAllFiles());
    loadDirectory(tree);
  } catch {
    /* ignore */
  }
}

// ── Sidebar settings change handler ────────────────────────
async function handleSidebarSettingsChange({ sort, showAllFiles: allFiles }) {
  // Save to config
  try {
    const existing = await backend.getConfig();
    await backend.saveConfig({
      ...existing,
      sidebar_sort: sort,
      sidebar_show_all_files: allFiles,
    });
  } catch {
    /* ignore */
  }

  // Refresh tree if showAllFiles changed (needs re-fetch)
  await refreshSidebar();
}

// ── Open folder dialog ─────────────────────────────────────
async function handleOpenFile() {
  try {
    if (isLocalTauri()) {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const mdFilter = {
        name: 'Markdown / Text',
        extensions: ['md', 'markdown', 'mdown', 'mkd', 'mdx', 'qmd', 'txt'],
      };
      const allFilter = { name: 'All Files', extensions: ['*'] };
      // In source code mode, default to All Files so any source file is pickable.
      const filters = sourceCodeModeEnabled ? [allFilter, mdFilter] : [mdFilter, allFilter];
      const selected = await open({ directory: false, multiple: false, filters });
      if (selected) await handleFileSelect(selected);
    } else {
      showToast('このモードではファイルを開く操作に未対応です（フォルダを開いてください）', {
        type: 'error',
        duration: 6000,
      });
    }
  } catch (e) {
    console.error('Failed to open file:', e);
    showToast(`ファイルを開けませんでした: ${e?.message || e}`, { type: 'error', duration: 8000 });
  }
}

async function handleOpenFolder() {
  try {
    if (isLocalTauri()) {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const folder = await open({ directory: true, multiple: false });
      if (folder) {
        setVaultPath(folder);
        const tree = await backend.readDirTree(folder, getShowAllFiles());
        loadDirectory(tree);
        watchVault(vaultPath);
        scheduleSessionSave();
        if (!tree || tree.length === 0) {
          showToast(
            'このフォルダに表示できるファイルがありません（設定で「全ファイル表示」を試してください）',
            {
              duration: 6000,
            },
          );
        }
      }
    } else {
      openFolderPicker(async (folder) => {
        setVaultPath(folder);
        const tree = await backend.readDirTree(folder, getShowAllFiles());
        loadDirectory(tree);
        watchVault(vaultPath);
        scheduleSessionSave();
      });
    }
  } catch (e) {
    console.error('Failed to open folder:', e);
    showToast(`フォルダを開けませんでした: ${e?.message || e}`, { type: 'error', duration: 8000 });
  }
}

// ── Helpers ────────────────────────────────────────────────

/**
 * Save the active pane's tab state (cursor, editor and preview scroll) before
 * switching. Called by tabs.js for every switch path, with the still-active tab.
 */
function saveActivePaneTabState(tab = getActiveTab()) {
  if (!tab || tab.kind === 'image') return;
  const pane = getActivePane();
  const view = currentView();
  if (view) {
    updateTabCursor(tab.id, getCursor(view));
    updateTabScroll(tab.id, getScroll(view));
  }
  if (pane && pane.previewContainer) {
    updateTabPreviewScroll(tab.id, pane.previewContainer.scrollTop);
  }
}

// ── Global keyboard shortcuts ──────────────────────────────
// Save the active tab to disk. Used by Ctrl+S (save) and Ctrl+Shift+S (save as).
async function performSave({ forceDialog }) {
  // Save what the user sees: an edit still open in the preview goes in first.
  commitInlineEdit();
  const tab = getActiveTab();
  const view = currentView();
  if (!tab || tab.kind === 'image' || !view) return;
  const content = getContent(view);

  // Quick path: existing path + not forcing dialog → save with a conflict check
  if (tab.path && !forceDialog) {
    await saveWithConflictCheck(tab, content);
    return;
  }

  // A tab on a remote host (or a new one while a remote folder is open): the
  // native dialog only sees this machine, so ask for a path on that host.
  const base = tab.path || vaultPath || '';
  if (isRemotePath(base)) {
    await saveRemoteAs(tab, content, base);
    return;
  }

  // Dialog path (no path yet, or explicit Save As)
  try {
    let filePath;
    if (isLocalTauri()) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      filePath = await save({
        filters: [{ name: 'Markdown', extensions: ['md', 'qmd'] }],
        defaultPath: tab.path || vaultPath || undefined,
      });
    } else {
      openSavePicker(tab.path || vaultPath || '', async (filePath) => {
        const ok = await triggerSave(filePath, content, { onError: showSaveError });
        if (ok) {
          updateTabPath(tab.id, filePath);
          markClean(tab.id);
          await markTabSynced(tab.id, content);
          refreshSidebar();
        }
      });
      return;
    }
    if (filePath) {
      const ok = await triggerSave(filePath, content, { onError: showSaveError });
      if (ok) {
        updateTabPath(tab.id, filePath);
        markClean(tab.id);
        await markTabSynced(tab.id, content);
        refreshSidebar();
      }
    }
  } catch (err) {
    console.error('Save failed:', err);
    showToast(`保存できませんでした: ${err?.message || err}`, { type: 'error', duration: 6000 });
  }
}

/**
 * "Save As" for a remote tab: ask for a path on the same host, confirm
 * before writing over another file, then point the tab at the new path.
 * `base` is the tab's path, or the remote folder open when it has none.
 */
async function saveRemoteAs(tab, content, base) {
  const dir = tab.path ? remoteParent(tab.path) : base;
  const host = splitRemotePath(`${base}/`)?.host || '';
  const initial = displayRemotePath(tab.path || resolveRemotePath(base, 'untitled.md'));
  // Candidates come through the tab's own connection, so only the folders
  // it was opened on (and below) can be listed.
  const listed = new Map();
  const complete = async (text) => {
    const query = saveAsCompletionQuery(dir, text);
    if (!query) return [];
    if (!listed.has(query.dir)) {
      listed.set(
        query.dir,
        backend.readDirTree(query.dir, true).catch(() => []),
      );
    }
    return saveAsCompletions(query, await listed.get(query.dir));
  };
  const typed = await promptDialog(
    `名前を付けて保存（${escapeHtml(host)} 上のパス）`,
    initial,
    '保存',
    { complete },
  );
  if (typed == null) return;
  const filePath = remoteSaveAsPath(dir, typed);
  if (!filePath) {
    showToast(`${host} 上のファイルのパスを指定してください（別のホストには保存できません）`, {
      type: 'error',
      duration: 6000,
    });
    return;
  }
  if (filePath !== tab.path) {
    let exists = false;
    try {
      await backend.readFile(filePath);
      exists = true;
    } catch {
      /* not there (or unreadable): nothing to overwrite */
    }
    if (
      exists &&
      !(await confirmDialog(
        `${escapeHtml(displayRemotePath(filePath))} は既にあります。上書きしますか？`,
        { okLabel: '上書き', danger: true },
      ))
    ) {
      return;
    }
  }
  const ok = await triggerSave(filePath, content);
  if (!ok) {
    showToast(`保存に失敗しました: ${displayRemotePath(filePath)}`, {
      type: 'error',
      duration: 6000,
    });
    return;
  }
  updateTabPath(tab.id, filePath);
  markClean(tab.id);
  await markTabSynced(tab.id, content);
  refreshSidebar();
}

/** Set a tab's disk-sync baseline hash to match the given content. */
async function markTabSynced(tabId, content) {
  const hash = await sha256Hex(content);
  if (hash) setTabDiskHash(tabId, hash);
}

/**
 * Save to an existing file, but first verify it wasn't changed on disk since we
 * last synced. On conflict, show a diff and let the user overwrite, reload the
 * disk version, or cancel. Independent of the async file watcher (and works in
 * browser mode where there is no watcher).
 */
async function saveWithConflictCheck(tab, content) {
  let diskContent = null;
  try {
    diskContent = await backend.readFile(tab.path);
  } catch {
    diskContent = null; // missing/unreadable → nothing to conflict with
  }

  if (diskContent != null) {
    const currentDiskHash = await sha256Hex(diskContent);
    const warn = shouldWarnConflict({
      loadedHash: getTabDiskHash(tab.id),
      currentDiskHash,
      diskContent,
      editorContent: content,
    });
    if (warn) {
      showConflictDialog({
        fileName: getFilename(tab.path),
        diskContent,
        editorContent: content,
        onOverwrite: () => finalizeSave(tab, content),
        onReload: () => applyReloadToAllPanes(tab.path, diskContent, tab.id),
        onCancel: () => {},
      });
      return;
    }
  }

  await finalizeSave(tab, content);
}

function showSaveError(message) {
  showToast(message, { type: 'error', duration: 8000 });
}

/** Write content to the tab's path and update clean/baseline state. */
async function finalizeSave(tab, content) {
  const ok = await triggerSave(tab.path, content, { onError: showSaveError });
  if (ok) {
    markClean(tab.id);
    await markTabSynced(tab.id, content);
    refreshSidebar();
  }
}

// Smart close: pane if multiple panes exist, otherwise the active tab.
function smartClose() {
  if (getPaneCount() > 1) {
    closeActivePane();
  } else {
    const active = getActiveTab();
    if (active) closeTab(active.id);
  }
}

// Alt の単押しでメニューバーを開く（Windows のメニューバーと同じ作法）。
// Alt+文字は組み合わせなので、Emacs モードでは M-f 等を奪わないよう
// 単押しだけを有効にする。
const altTap = createAltTap({ onTap: () => focusMenuBar() });

function handleGlobalKeys(e) {
  // メニューが開いている間は左右で隣のメニューへ移る
  if (isMenuOpen() && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    if (moveOpenMenu(e.key === 'ArrowRight' ? 1 : -1)) {
      e.preventDefault();
      return;
    }
  }

  // Alt+key shortcuts (browser-friendly fallbacks; harmless in Tauri)
  if (e.altKey && !e.ctrlKey) {
    // In Emacs mode, let Alt-* fall through to CodeMirror (M-b/f/v/d/w etc.).
    // 単押し（altTap）だけは keyup 側で拾うので、ここで return してよい。
    if (getMode() === 'emacs') return;
    // Alt+F/E/V/... はメニューバーのアクセスキー。該当が無ければ従来の
    // Alt ショートカット（Alt+N/T/W/O）に落ちる。
    if (e.key.length === 1 && openMenuByAccessKey(e.key)) {
      e.preventDefault();
      return;
    }
    switch (e.key) {
      case 'n':
      case 't':
        e.preventDefault();
        openTab(null, '');
        return;
      case 'w': {
        e.preventDefault();
        smartClose();
        return;
      }
      case 'o':
        e.preventDefault();
        handleOpenFolder();
        return;
    }
  }

  // Escape inside a side pane (filer / outline / AI panel) returns focus to the
  // editor. Scoped to those panes so the editor's own Escape handling
  // (Vim/Emacs insert exit, inline-completion dismiss) is never disturbed.
  if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const active = document.activeElement;
    const sidebar = document.getElementById('sidebar');
    const aiPanel = document.getElementById('ai-panel');
    if ((sidebar && sidebar.contains(active)) || (aiPanel && aiPanel.contains(active))) {
      e.preventDefault();
      e.stopPropagation();
      focusActiveEditor();
    }
    return;
  }

  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return;

  // Tab switching, handled up-front and uniformly so it works in every editor
  // mode (Normal/Vim/Emacs). The key→action mapping lives in the pure
  // tabActionForKey() so it stays testable. Ctrl+PageDown/PageUp are kept as
  // focus-neutral aliases of Ctrl+Tab / Ctrl+Shift+Tab because on Linux
  // (WebKitGTK) Ctrl+Shift+Tab is swallowed as backward focus navigation and
  // never reaches JS — PageUp/PageDown always do (matches browsers / VS Code).
  const tabAction = tabActionForKey(e);
  if (tabAction) {
    e.preventDefault();
    e.stopPropagation();
    // Apply an open preview edit while its tab is still the active one.
    commitInlineEdit();
    if (tabAction === 'next') nextTab();
    else prevTab();
    return;
  }

  // Bare Ctrl+letter is reserved for the editor (CodeMirror / Vim / Emacs).
  // We preventDefault on keys whose browser default would be intrusive
  // (Save Page, refresh, close window, etc.) but otherwise let CodeMirror handle.
  if (!e.shiftKey && !e.altKey) {
    // Bare Ctrl + non-letter app shortcuts. Intercepted BEFORE the
    // editor-pass-through below so they survive in vim/emacs modes too
    // (they don't conflict with editor keybindings).
    switch (e.key) {
      case ',':
        e.preventDefault();
        e.stopPropagation();
        openSettings();
        return;
      case '-':
        e.preventDefault();
        e.stopPropagation();
        setFontSize(Math.max(10, getFontSize() - 1));
        return;
      case '=':
      case '+':
        e.preventDefault();
        e.stopPropagation();
        setFontSize(Math.min(32, getFontSize() + 1));
        return;
      case 'ArrowLeft':
        e.preventDefault();
        e.stopPropagation();
        focusPane('left');
        return;
      case 'ArrowRight':
        e.preventDefault();
        e.stopPropagation();
        focusPane('right');
        return;
      case 'ArrowUp':
        e.preventDefault();
        e.stopPropagation();
        focusPane('up');
        return;
      case 'ArrowDown':
        e.preventDefault();
        e.stopPropagation();
        focusPane('down');
        return;
    }

    // Ctrl+S = Save (conventional). Skipped in Emacs, where Ctrl+S is isearch
    // and saving is done with the native C-x C-s chord instead.
    if (e.key === 's' && getMode() !== 'emacs') {
      e.preventDefault();
      e.stopPropagation();
      performSave({ forceDialog: false });
      return;
    }

    // Ctrl+O = Open File (normal mode only; vim/emacs keep Ctrl-O for the
    // editor and use the File menu instead).
    if (isOpenFileShortcut(e, getMode())) {
      e.preventDefault();
      e.stopPropagation();
      handleOpenFile();
      return;
    }

    // Ctrl+P = Print (normal mode only). Intercept so the browser doesn't print
    // the whole app window; vim/emacs keep Ctrl-P for the editor and print via
    // the File menu instead.
    if (isPrintShortcut(e, getMode())) {
      e.preventDefault();
      e.stopPropagation();
      printActive();
      return;
    }

    const blockBrowserDefault = ['s', 'r', 'w', 't', 'n', 'o', 'u'];
    if (blockBrowserDefault.includes(e.key)) {
      // CRITICAL: do NOT preventDefault in emacs mode. CodeMirror's runHandlers
      // checks event.defaultPrevented and skips ALL handlers (including emacs's
      // keymap) if it's already true. So calling preventDefault here would block
      // Ctrl+S/W/N/R from reaching emacs (kill-region, isearch, etc.).
      // In Vim mode the vim plugin swallows everything anyway, so it's safe.
      // In Normal mode we still want to block browser defaults.
      if (getMode() !== 'emacs') {
        e.preventDefault();
      }
      return;
    }
    // All bare Ctrl+letter keys pass through to CodeMirror / Vim / Emacs.
    // (AI Chat is on Ctrl+Shift+I, AI Composer on Ctrl+Shift+C — handled below.
    // Ctrl+I is left free for the editor, e.g. italic conventions.)
    return;
  }

  // From here on, modifier-laden combos. Ctrl+Shift+letter = app actions.
  //
  // Normalize single-character keys to uppercase before matching. With Shift
  // held, e.key for a letter is normally the uppercase form, but Caps Lock
  // (Shift + Caps cancels for letters) or some keyboard layout / IME states
  // can deliver the lowercase form — which caused Ctrl+Shift+S etc. to fall
  // through silently. The Ctrl+Alt+S handler above already guards both cases.
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;

  // Help: Ctrl+? (Ctrl+Shift+/)
  if (key === '?' || (key === '/' && e.shiftKey)) {
    e.preventDefault();
    e.stopPropagation();
    openHelp();
    return;
  }

  // AI Chat: Ctrl+Shift+I — open + focus the input; if already focused inside
  // the panel, close it and return to the editor.
  if (key === 'I' && e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();

    const panel = document.getElementById('ai-panel');
    const wasOpen = isAIPanelOpen();
    if (wasOpen && panel && panel.contains(document.activeElement)) {
      toggleAIPanel(); // close
      focusActiveEditor();
      return;
    }

    const view = currentView();
    let selectedText = '';
    if (view) {
      const { from, to } = view.state.selection.main;
      if (from !== to) selectedText = view.state.sliceDoc(from, to);
    }

    // Open if closed; if already open (focus elsewhere), keep it open and just
    // refresh the selection context before moving focus into it.
    if (!wasOpen) {
      toggleAIPanel(selectedText);
    } else if (selectedText) {
      updateSelectedContext(selectedText);
    }

    const aiPanelContent = document.getElementById('ai-panel-content');
    if (aiPanelContent && !aiPanelContent.hasChildNodes()) {
      initChatPanel(aiPanelContent, {
        getVaultPath: () => vaultPath,
        getActiveView: () => currentView(),
      }).then(() => {
        if (selectedText) updateSelectedContext(selectedText);
        const activeTab = getActiveTab();
        if (activeTab) updateDocContext(activeTab.path, activeTab.content);
        focusAIPanelInput();
      });
    } else {
      focusAIPanelInput();
    }
    return;
  }

  // AI Composer: Ctrl+Shift+C
  if (key === 'C' && e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();
    const view = currentView();
    if (view) openComposerForView(view);
    return;
  }

  // Mode cycle: Ctrl+Shift+M
  if (key === 'M' && e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();
    cycleMode();
    return;
  }

  // Go to path: Ctrl+Shift+P — open a file or folder by typing its path.
  // Works in every mode; bare Ctrl+P is left to the editor (emacs previous-line
  // / browser print).
  if (isGoToPathShortcut(e)) {
    e.preventDefault();
    e.stopPropagation();
    handleGoToPath();
    return;
  }

  switch (key) {
    // ── App actions on Ctrl+Shift+letter ───────────────────
    case 'S':
      // Ctrl+Shift+S = Save As (force the dialog). Plain save is Ctrl+S.
      e.preventDefault();
      e.stopPropagation();
      performSave({ forceDialog: true });
      return;
    case 'R':
      e.preventDefault();
      e.stopPropagation();
      manualReload();
      return;
    case 'W':
      e.preventDefault();
      e.stopPropagation();
      smartClose();
      return;
    case 'T':
      e.preventDefault();
      e.stopPropagation();
      openTab(null, '');
      return;
    case 'N':
      // Ctrl+Shift+N opens a new window (Tauri only); new tab is Ctrl+Shift+T.
      e.preventDefault();
      e.stopPropagation();
      if (isLocalTauri()) openInNewWindow(null);
      else openTab(null, '');
      return;
    case 'O':
      e.preventDefault();
      e.stopPropagation();
      handleOpenFolder();
      return;
    case 'X':
      // Ctrl+Shift+X: the remote view, open or shut ("eXternal"; R is
      // reload). Desktop app only; a no-op elsewhere.
      e.preventDefault();
      e.stopPropagation();
      toggleRemoteView();
      return;
    case 'E':
      e.preventDefault();
      e.stopPropagation();
      cycleSidebarFocus();
      return;
    case 'U':
      // Ctrl+Shift+U: show the active file's folder in the file tree.
      e.preventDefault();
      e.stopPropagation();
      handleRevealActiveFileDir();
      return;
    case 'J':
      e.preventDefault();
      e.stopPropagation();
      setViewMode('editor');
      return;
    case 'K':
      e.preventDefault();
      e.stopPropagation();
      setViewMode('split');
      return;
    case 'L':
      e.preventDefault();
      e.stopPropagation();
      setViewMode('preview');
      return;
    case 'G':
      // Ctrl+Shift+G: insert a Markdown table via the grid-size popover.
      e.preventDefault();
      e.stopPropagation();
      openTableGridPicker();
      return;
    case 'B':
      // Ctrl+Shift+B: toggle the (normally hidden) menu bar.
      e.preventDefault();
      e.stopPropagation();
      toggleMenuBar();
      return;

    // ── Other shortcuts unchanged ──────────────────────────
    // (Ctrl+Tab / Ctrl+Shift+Tab handled up-front via tabActionForKey.)
    case '|':
    case 'D':
      if (e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        splitVertical();
      }
      return;
    case '\\':
    case 'H':
      if (e.shiftKey || e.key === '\\') {
        e.preventDefault();
        e.stopPropagation();
        splitHorizontal();
      }
      return;
    // App (UI) font size: Ctrl+Shift+= / Ctrl+Shift+- (the '+' / '_' keys with
    // Shift). Editor font size lives on bare Ctrl+= / Ctrl+- above.
    case '+':
    case '=':
      e.preventDefault();
      e.stopPropagation();
      setUiFontSize(getUiFontSize() + 1);
      return;
    case '_':
    case '-':
      e.preventDefault();
      e.stopPropagation();
      setUiFontSize(getUiFontSize() - 1);
      return;
    // Editor font size (Ctrl±) and pane focus (Ctrl+Arrows) and settings (Ctrl+,)
    // live on bare Ctrl above — not duplicated here.
  }
}

// ── Start ──────────────────────────────────────────────────
// Browser mode hands us its API token once, in the URL. Claim it before any
// code can issue a request, and before the address bar is copied anywhere.
backend.captureTokenFromUrl();

// A tab with no usable token can load the page but nothing else, so say so
// plainly rather than letting every save fail on its own.
window.addEventListener(AUTH_FAILED_EVENT, () => showAuthBanner());
window.addEventListener(LOCKED_OUT_EVENT, (e) =>
  showAuthBanner(document, { lockedOutSec: e.detail ? e.detail.retryAfterSec : null }),
);
document.addEventListener('DOMContentLoaded', () => {
  if (!backend.isLocalTauri() && !backend.isAuthenticated()) showAuthBanner();
  init();
});
