<script lang="ts">
import { onDestroy } from "svelte";
import {
	clampContextMenuPosition,
	isCompactMobileViewport,
	mountContextMenuBackdrop,
	portalToChatModalLayer,
	subscribeChatContextMenuOpen,
} from "../chatContextMenu";
import {
	closeChatActionSheet,
	fadeChatSheetBackdrop,
} from "../chatSheetMotion";
import {
	attachSwipeDismiss,
	formatSwipeBackdropAlpha,
} from "../chatSwipeDismiss";
import { formatPlatformLabel } from "../playlistClient";
import { resolveMusicThumbUrl, resolveSafeExternalUrl } from "./musicHelpers";
import { useMusicPanel } from "./musicPanelState.svelte";

const mp = useMusicPanel();
const { session } = mp.chat;

const SOURCE_ID = "music-playlist-contextmenu";

let menuEl: HTMLDivElement | null = $state(null);
let dialogEl: HTMLDialogElement | null = $state(null);
let pressedBackdrop: HTMLButtonElement | null = null;
let sheetDragY = $state(0);
let sheetBackdropAlpha = $state("");
let posX = $state(0);
let posY = $state(0);

const isMobileSheet = $derived(
	Boolean(mp.playlistContextMenu && isCompactMobileViewport()),
);

function syncMenuPosition(node: HTMLDivElement) {
	if (!mp.playlistContextMenu || typeof window === "undefined") return;
	const rect = node.getBoundingClientRect();
	const next = clampContextMenuPosition(
		mp.playlistContextMenu.rawX,
		mp.playlistContextMenu.rawY,
		rect.width || 224,
		rect.height || 220,
	);
	posX = next.x;
	posY = next.y;
}

function mountDesktopMenu(node: HTMLDivElement) {
	menuEl = node;
	const cleanupBackdrop = mountContextMenuBackdrop(() =>
		mp.closePlaylistContextMenu(),
	);
	const cleanupPortal = portalToChatModalLayer(node);
	syncMenuPosition(node);
	let ro: ResizeObserver | null = null;
	if (typeof ResizeObserver !== "undefined") {
		ro = new ResizeObserver(() => {
			syncMenuPosition(node);
		});
		ro.observe(node);
	}
	return {
		update() {
			syncMenuPosition(node);
		},
		destroy() {
			ro?.disconnect();
			cleanupPortal();
			cleanupBackdrop();
			if (menuEl === node) menuEl = null;
		},
	};
}

function openMobileSheetDialog(dialog: HTMLDialogElement) {
	dialogEl = dialog;
	const cleanupPortal = portalToChatModalLayer(dialog);
	if (!dialog.open) {
		dialog.showModal();
	}
	return {
		destroy() {
			if (dialog.open) dialog.close();
			cleanupPortal();
			if (dialogEl === dialog) dialogEl = null;
		},
	};
}

function bindSheetSwipe(sheetEl: HTMLDivElement) {
	const detach = attachSwipeDismiss(sheetEl, {
		axis: "y",
		direction: 1,
		isActive: () => isCompactMobileViewport(),
		canStart: () =>
			sheetEl.scrollTop <= 1 && !window.getSelection()?.toString().trim(),
		checkScrollBoundary: true,
		onDrag: (offsetPx, progress) => {
			sheetDragY = offsetPx;
			sheetBackdropAlpha = formatSwipeBackdropAlpha(progress);
		},
		onDismiss: () => {
			sheetDragY = 0;
			sheetBackdropAlpha = "";
			mp.closePlaylistContextMenu();
		},
		onCancel: () => {
			sheetDragY = 0;
			sheetBackdropAlpha = "";
		},
	});
	return {
		destroy() {
			detach();
		},
	};
}

$effect(() => {
	if (!mp.playlistContextMenu) {
		mp.playlistContextMenuScrollTargets = null;
		pressedBackdrop = null;
		sheetDragY = 0;
		sheetBackdropAlpha = "";
		return;
	}
	posX = mp.playlistContextMenu.x;
	posY = mp.playlistContextMenu.y;
	const unsubOther = subscribeChatContextMenuOpen(SOURCE_ID, () => {
		mp.closePlaylistContextMenu();
	});
	if (isMobileSheet) {
		return () => {
			unsubOther();
		};
	}

	const onPointerDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement | null;
		if (
			target?.closest("[data-playlist-context-menu]") ||
			target?.hasAttribute?.("data-chat-context-backdrop")
		) {
			return;
		}
		mp.closePlaylistContextMenu();
	};
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			e.preventDefault();
			mp.closePlaylistContextMenu();
		}
	};
	const onScroll = (e: Event) => {
		const target = e.target;
		if (target instanceof Node && menuEl?.contains(target)) return;
		if (
			mp.playlistContextMenuScrollTargets &&
			target &&
			!mp.playlistContextMenuScrollTargets.has(target)
		) {
			return;
		}
		mp.closePlaylistContextMenu();
	};
	window.addEventListener("pointerdown", onPointerDown, true);
	window.addEventListener("keydown", onKeyDown, true);
	window.addEventListener("scroll", onScroll, true);
	return () => {
		unsubOther();
		window.removeEventListener("pointerdown", onPointerDown, true);
		window.removeEventListener("keydown", onKeyDown, true);
		window.removeEventListener("scroll", onScroll, true);
	};
});

onDestroy(() => {
	menuEl = null;
	dialogEl = null;
});
</script>

{#if mp.playlistContextMenu}
  {@const pl = mp.playlistContextMenu.playlist}
  {@const ctx = mp.playlistContextMenu}
  {@const isCollective = pl.id === "pl_collective_favorites"}
  {@const displayTitle = isCollective ? "全站收藏" : pl.title}
  {@const safeSourceUrl = !pl.isSystemProtected ? resolveSafeExternalUrl(pl.sourceUrl) : ""}
  {@const canManage = mp.canManagePlaylist(pl) && !isCollective}
  {@const canFeature = Boolean(session.currentUser?.isAdmin && !pl.isSystemProtected && !isCollective)}
  {@const canDelete = Boolean(!pl.isSystemProtected && mp.canManagePlaylist(pl) && mp.isOwnPlaylist(pl))}
  {@const confirmingDelete = mp.confirmDeletePlaylistId === pl.id}
  {@const subtitle = isCollective
    ? `由大家共同收藏 · ${pl.trackCount} 首`
    : `${formatPlatformLabel(pl.platform)} · ${pl.trackCount} 首`}
  {@const hasSourceGroup = Boolean((pl.ownerKey && !isCollective) || safeSourceUrl)}
  {@const hasManageGroup = Boolean(canManage || canFeature)}

  {#if isMobileSheet}
    <dialog
      use:openMobileSheetDialog
      out:fadeChatSheetBackdrop
      class="chat-mobile-action-sheet-wrap"
      aria-label={`歌单操作：${displayTitle}`}
      oncancel={(e) => {
        e.preventDefault();
        mp.closePlaylistContextMenu();
      }}
    >
      <button
        type="button"
        class="chat-mobile-action-sheet-backdrop"
        style={sheetBackdropAlpha
          ? `opacity: ${sheetBackdropAlpha}; transition: none;`
          : undefined}
        aria-label="关闭歌单操作菜单"
        onpointerdown={(e) => (pressedBackdrop = e.currentTarget)}
        onpointercancel={() => (pressedBackdrop = null)}
        onclick={(e) => {
          if (e.detail === 0 || e.currentTarget === pressedBackdrop) {
            mp.closePlaylistContextMenu();
          }
          pressedBackdrop = null;
        }}
      ></button>

      <div
        class="chat-mobile-action-sheet"
        use:bindSheetSwipe
        style={sheetDragY > 0
          ? `transform: translate3d(0, ${sheetDragY}px, 0); transition: none;`
          : undefined}
        out:closeChatActionSheet
      >
        <div class="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mb-2 shrink-0" aria-hidden="true"></div>

        <div class="flex items-center gap-2.5 px-1 pb-2.5 mb-2 border-b border-[var(--skin-line)]">
          <div class="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 border border-black/5 dark:border-white/10 flex items-center justify-center">
            {#if isCollective}
              <div class="w-full h-full bg-amber-100 flex items-center justify-center">
                <svg class="w-5 h-5 text-amber-500" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <polygon points="12 1.9 14.35 9.15 21.95 9.15 15.8 13.62 18.15 20.87 12 16.39 5.85 20.87 8.2 13.62 2.05 9.15 9.65 9.15" />
                </svg>
              </div>
            {:else if pl.coverUrl}
              <img src={resolveMusicThumbUrl(pl.coverUrl, 120)} alt="" class="w-full h-full object-cover" />
            {:else}
              <span class="text-base text-(--primary)">♪</span>
            {/if}
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-[14.5px] font-bold text-[var(--skin-text)] truncate leading-snug">
              {displayTitle}
            </div>
            <div class="text-[12.5px] text-[var(--chat-meta-color)] truncate mt-0.5 leading-snug">
              {subtitle}
            </div>
          </div>
          <button
            type="button"
            class="chat-drawer-close-btn shrink-0"
            aria-label="关闭菜单"
            onclick={() => mp.closePlaylistContextMenu()}
          >
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div class="chat-mobile-sheet-controls flex flex-col gap-1">
          <!-- 1. 浏览与播放 -->
          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-large"
            onclick={() => {
              mp.closePlaylistContextMenu();
              void mp.openPlaylistDetail(pl.id, false, pl);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
            <span>打开歌单</span>
          </button>

          {#if pl.trackCount > 0}
            <button
              type="button"
              disabled={mp.isRandomizing}
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                mp.closePlaylistContextMenu();
                void mp.handleRandomPlayFromPlaylistSummary(pl);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
              <span>{mp.isRandomizing ? "正在随机点歌…" : "随机点一首"}</span>
            </button>
          {/if}

          <!-- 2. 来源与链接 -->
          {#if hasSourceGroup}
            <div class="h-px bg-[var(--chat-divider-color)] my-0.5"></div>

            {#if pl.ownerKey && !isCollective}
              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closePlaylistContextMenu();
                  mp.openRequesterProfile(pl.ownerKey, pl.ownerName || "房友");
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <span>查看创建者资料{pl.ownerName ? `（${pl.ownerName}）` : ""}</span>
              </button>
            {/if}

            {#if safeSourceUrl}
              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closePlaylistContextMenu();
                  window.open(safeSourceUrl, "_blank", "noopener,noreferrer");
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M15 3h6v6" />
                  <path d="M10 14 21 3" />
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                </svg>
                <span>前往原平台歌单</span>
              </button>

              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closePlaylistContextMenu();
                  void mp.copyTextWithNotice(safeSourceUrl, "歌单链接");
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
                <span>复制歌单链接</span>
              </button>
            {/if}
          {/if}

          <!-- 3. 歌单管理 -->
          {#if hasManageGroup}
            <div class="h-px bg-[var(--chat-divider-color)] my-0.5"></div>

            {#if canManage}
              <button
                type="button"
                disabled={mp.isRefreshingPlaylistId === pl.id}
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closePlaylistContextMenu();
                  void mp.handleRefreshPlaylist(pl);
                }}
              >
                <svg class={mp.isRefreshingPlaylistId === pl.id ? "animate-spin" : ""} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
                <span>{mp.isRefreshingPlaylistId === pl.id ? "正在同步…" : "刷新同步"}</span>
              </button>
            {/if}

            {#if canFeature}
              <button
                type="button"
                disabled={mp.isUpdatingFlagsId === pl.id}
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closePlaylistContextMenu();
                  void mp.handleTogglePlaylistFlag(pl, "isFeatured");
                }}
              >
                <svg class={pl.isFeatured ? "text-amber-400" : ""} viewBox="0 0 24 24" fill={pl.isFeatured ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polygon points="12 1.9 14.35 9.15 21.95 9.15 15.8 13.62 18.15 20.87 12 16.39 5.85 20.87 8.2 13.62 2.05 9.15 9.65 9.15" />
                </svg>
                <span>{pl.isFeatured ? "取消房间精选" : "设为房间精选"}</span>
              </button>
            {/if}
          {/if}

          <!-- 4. 底部删除区 -->
          {#if canDelete}
            <div class="h-px bg-[var(--chat-divider-color)] my-0.5"></div>
            <button
              type="button"
              disabled={mp.isDeletingPlaylistId === pl.id}
              class="chat-mobile-sheet-action-btn is-large is-danger"
              onclick={() => {
                if (confirmingDelete) mp.closePlaylistContextMenu();
                void mp.handleDeletePlaylist(pl);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                {#if confirmingDelete}
                  <polyline points="20 6 9 17 4 12" />
                {:else}
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                {/if}
              </svg>
              <span>
                {mp.isDeletingPlaylistId === pl.id
                  ? "正在删除…"
                  : confirmingDelete
                    ? "再次点击确认删除"
                    : "删除歌单"}
              </span>
            </button>
          {/if}
        </div>
      </div>
    </dialog>
  {:else}
    {#key `${ctx.rawX}-${ctx.rawY}-${pl.id}`}
      <div
        use:mountDesktopMenu
        data-playlist-context-menu
        role="menu"
        aria-label={`歌单操作：${displayTitle}`}
        class="chat-context-menu chat-context-menu--music"
        style="left: {posX}px; top: {posY}px;"
        oncontextmenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div class="chat-context-menu-header flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 border border-black/5 dark:border-white/10 flex items-center justify-center">
            {#if isCollective}
              <div class="w-full h-full bg-amber-100 flex items-center justify-center">
                <svg class="w-4.5 h-4.5 text-amber-500" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <polygon points="12 1.9 14.35 9.15 21.95 9.15 15.8 13.62 18.15 20.87 12 16.39 5.85 20.87 8.2 13.62 2.05 9.15 9.65 9.15" />
                </svg>
              </div>
            {:else if pl.coverUrl}
              <img src={resolveMusicThumbUrl(pl.coverUrl, 120)} alt="" class="w-full h-full object-cover" />
            {:else}
              <span class="text-sm text-(--primary)">♪</span>
            {/if}
          </div>
          <div class="min-w-0 flex-1">
            <div class="chat-context-menu-title text-[12.5px]!">{displayTitle}</div>
            <div class="chat-context-menu-subtitle text-[11.5px]!">{subtitle}</div>
          </div>
        </div>

        <!-- 1. 浏览与播放 -->
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            mp.closePlaylistContextMenu();
            void mp.openPlaylistDetail(pl.id, false, pl);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
          <span>打开歌单</span>
        </button>

        {#if pl.trackCount > 0}
          <button
            type="button"
            role="menuitem"
            disabled={mp.isRandomizing}
            class="chat-context-menu-item"
            onclick={() => {
              mp.closePlaylistContextMenu();
              void mp.handleRandomPlayFromPlaylistSummary(pl);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="16 3 21 3 21 8" />
              <line x1="4" y1="20" x2="21" y2="3" />
              <polyline points="21 16 21 21 16 21" />
              <line x1="15" y1="15" x2="21" y2="21" />
              <line x1="4" y1="4" x2="9" y2="9" />
            </svg>
            <span>{mp.isRandomizing ? "正在随机点歌…" : "随机点一首"}</span>
          </button>
        {/if}

        <!-- 2. 来源与链接 -->
        {#if hasSourceGroup}
          <div class="chat-context-menu-divider"></div>

          {#if pl.ownerKey && !isCollective}
            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item"
              onclick={() => {
                mp.closePlaylistContextMenu();
                mp.openRequesterProfile(pl.ownerKey, pl.ownerName || "房友");
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>查看创建者资料</span>
            </button>
          {/if}

          {#if safeSourceUrl}
            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item"
              onclick={() => {
                mp.closePlaylistContextMenu();
                window.open(safeSourceUrl, "_blank", "noopener,noreferrer");
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M15 3h6v6" />
                <path d="M10 14 21 3" />
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
              <span>前往原平台歌单</span>
            </button>

            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item"
              onclick={() => {
                mp.closePlaylistContextMenu();
                void mp.copyTextWithNotice(safeSourceUrl, "歌单链接");
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              <span>复制歌单链接</span>
            </button>
          {/if}
        {/if}

        <!-- 3. 歌单管理 -->
        {#if hasManageGroup}
          <div class="chat-context-menu-divider"></div>

          {#if canManage}
            <button
              type="button"
              role="menuitem"
              disabled={mp.isRefreshingPlaylistId === pl.id}
              class="chat-context-menu-item"
              onclick={() => {
                mp.closePlaylistContextMenu();
                void mp.handleRefreshPlaylist(pl);
              }}
            >
              <svg class={mp.isRefreshingPlaylistId === pl.id ? "animate-spin" : ""} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
              <span>{mp.isRefreshingPlaylistId === pl.id ? "正在同步…" : "刷新同步"}</span>
            </button>
          {/if}

          {#if canFeature}
            <button
              type="button"
              role="menuitem"
              disabled={mp.isUpdatingFlagsId === pl.id}
              class="chat-context-menu-item"
              onclick={() => {
                mp.closePlaylistContextMenu();
                void mp.handleTogglePlaylistFlag(pl, "isFeatured");
              }}
            >
              <svg class={pl.isFeatured ? "text-amber-400 opacity-100!" : ""} viewBox="0 0 24 24" fill={pl.isFeatured ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="12 1.9 14.35 9.15 21.95 9.15 15.8 13.62 18.15 20.87 12 16.39 5.85 20.87 8.2 13.62 2.05 9.15 9.65 9.15" />
              </svg>
              <span>{pl.isFeatured ? "取消房间精选" : "设为房间精选"}</span>
            </button>
          {/if}
        {/if}

        <!-- 4. 底部删除区 -->
        {#if canDelete}
          <div class="chat-context-menu-divider"></div>
          <button
            type="button"
            role="menuitem"
            disabled={mp.isDeletingPlaylistId === pl.id}
            class="chat-context-menu-item is-danger"
            onclick={() => {
              if (confirmingDelete) mp.closePlaylistContextMenu();
              void mp.handleDeletePlaylist(pl);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              {#if confirmingDelete}
                <polyline points="20 6 9 17 4 12" />
              {:else}
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              {/if}
            </svg>
            <span>
              {mp.isDeletingPlaylistId === pl.id
                ? "正在删除…"
                : confirmingDelete
                  ? "再次点击确认删除"
                  : "删除歌单"}
            </span>
          </button>
        {/if}
      </div>
    {/key}
  {/if}
{/if}
