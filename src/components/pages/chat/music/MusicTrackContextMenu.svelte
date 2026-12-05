<script lang="ts">
import { onDestroy } from "svelte";
import ChatAvatar from "../ChatAvatar.svelte";
import {
	clampContextMenuPosition,
	isCoarseOrMobileViewport,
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
import { formatClockSeconds } from "../services/format";
import { stripSiteSuffix } from "../services/identity";
import { resolveMusicThumbUrl } from "./musicHelpers";
import { useMusicPanel } from "./musicPanelState.svelte";

const mp = useMusicPanel();
const { session, music, engine } = mp.chat;

const SOURCE_ID = "music-track-contextmenu";

let menuEl: HTMLDivElement | null = $state(null);
let dialogEl: HTMLDialogElement | null = $state(null);
let pressedBackdrop: HTMLButtonElement | null = null;
let sheetDragY = $state(0);
let sheetBackdropAlpha = $state("");
let posX = $state(0);
let posY = $state(0);
let showInlineFavoriters = $state(false);

const isMobileSheet = $derived(
	Boolean(
		mp.trackContextMenu &&
			(isCoarseOrMobileViewport() ||
				mp.trackContextMenu.context?.trigger === "longpress"),
	),
);

function syncMenuPosition(node: HTMLDivElement) {
	if (!mp.trackContextMenu || typeof window === "undefined") return;
	const rect = node.getBoundingClientRect();
	const next = clampContextMenuPosition(
		mp.trackContextMenu.rawX,
		mp.trackContextMenu.rawY,
		rect.width || 224,
		rect.height || 260,
	);
	posX = next.x;
	posY = next.y;
}

function mountDesktopMenu(node: HTMLDivElement) {
	menuEl = node;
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
		isActive: () => isCoarseOrMobileViewport(),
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
			mp.closeTrackContextMenu();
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
	if (!mp.trackContextMenu) {
		mp.trackContextMenuScrollTargets = null;
		pressedBackdrop = null;
		sheetDragY = 0;
		sheetBackdropAlpha = "";
		showInlineFavoriters = false;
		return;
	}
	posX = mp.trackContextMenu.x;
	posY = mp.trackContextMenu.y;
	showInlineFavoriters = false;
	const unsubOther = subscribeChatContextMenuOpen(SOURCE_ID, () => {
		mp.closeTrackContextMenu();
	});
	if (isMobileSheet) {
		return () => {
			unsubOther();
		};
	}

	const onPointerDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement | null;
		if (target?.closest("[data-track-context-menu]")) return;
		mp.closeTrackContextMenu();
	};
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			e.preventDefault();
			mp.closeTrackContextMenu();
		}
	};
	const onScroll = (e: Event) => {
		const target = e.target;
		if (target instanceof Node && menuEl?.contains(target)) return;
		if (mp.trackContextMenuScrollTargets && target) {
			if (!mp.trackContextMenuScrollTargets.has(target)) return;
		} else if (
			mp.lyricsContainer &&
			target instanceof Node &&
			(target === mp.lyricsContainer || mp.lyricsContainer.contains(target))
		) {
			return;
		}
		mp.closeTrackContextMenu();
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

{#if mp.trackContextMenu}
  {@const ctx = mp.trackContextMenu}
  {@const ctxTrack = ctx.track}
  {@const ctxContext = ctx.context}
  {@const ctxSource = ctxContext?.source}
  {@const ctxIsFav = mp.isTrackFavorited(ctxTrack)}
  {@const ctxIsQueued = mp.isTrackQueued(ctxTrack)}
  {@const ctxIsCurrent = mp.isTrackCurrent(ctxTrack)}
  {@const ctxIsPrivatePlaying = mp.isTrackPrivatePlaying(ctxTrack)}
  {@const ctxExternalHref = mp.resolveTrackExternalHref(ctxTrack)}
  {@const ctxArtist = (ctxTrack.artist || "").trim()}
  {@const hasValidArtist = Boolean(ctxArtist && ctxArtist !== "未知歌手" && ctxArtist !== "未知")}
  {@const ctxQueueEntry = ctxContext?.queueEntry}
  {@const ctxRotationItem = ctxContext?.rotationItem}
  {@const ctxRequesterKey = (ctxContext?.requesterKey || ctxQueueEntry?.requesterKey || "").trim()}
  {@const rawRequesterName = ctxContext?.requesterName || ctxQueueEntry?.requesterName || ""}
  {@const ctxRequesterName = stripSiteSuffix(rawRequesterName) || rawRequesterName}
  {@const ctxPlaylistId = (ctxContext?.playlistId || ctxRotationItem?.sourcePlaylistId || ctxTrack.sourcePlaylistId || "").trim()}
  {@const ctxPlaylistTitle = (ctxContext?.playlistTitle || ctxRotationItem?.sourcePlaylistTitle || ctxTrack.sourcePlaylistTitle || "").trim()}
  {@const ctxFavoriters = ctxContext?.favoriters ?? []}
  {@const ctxFavCount = Math.max(ctxContext?.favoriteCount ?? 0, ctxFavoriters.length)}
  {@const thumbCover = resolveMusicThumbUrl(ctxTrack.cover, 120)}
  {@const platformLabel = ctxTrack.provider ? formatPlatformLabel(ctxTrack.provider) : ""}
  {@const voteCount = music.musicState?.voteCount ?? 0}
  {@const voteThreshold = music.musicState?.voteThreshold ?? 2}
  {@const metaSubtitle = [
    ctxArtist || "未知歌手",
    ctxTrack.durationSec ? formatClockSeconds(ctxTrack.durationSec) : "",
    ctxPlaylistTitle || platformLabel,
  ].filter(Boolean).join(" · ")}

  {#if isMobileSheet}
    <dialog
      use:openMobileSheetDialog
      out:fadeChatSheetBackdrop
      class="chat-mobile-action-sheet-wrap"
      aria-label={`歌曲操作：${ctxTrack.title}`}
      oncancel={(e) => {
        e.preventDefault();
        mp.closeTrackContextMenu();
      }}
    >
      <button
        type="button"
        class="chat-mobile-action-sheet-backdrop"
        style={sheetBackdropAlpha
          ? `opacity: ${sheetBackdropAlpha}; transition: none;`
          : undefined}
        aria-label="关闭歌曲操作菜单"
        onpointerdown={(e) => (pressedBackdrop = e.currentTarget)}
        onpointercancel={() => (pressedBackdrop = null)}
        onclick={(e) => {
          if (e.detail === 0 || e.currentTarget === pressedBackdrop) {
            mp.closeTrackContextMenu();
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
        <div class="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mb-3 shrink-0" aria-hidden="true"></div>

        <div class="flex items-center gap-3 px-1 pb-3 mb-3 border-b border-[var(--skin-line)]">
          <div class="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-(--primary)/12 border border-black/5 dark:border-white/10 flex items-center justify-center">
            {#if thumbCover}
              <img src={thumbCover} alt="" class="w-full h-full object-cover" />
            {:else}
              <span class="text-lg text-(--primary)">♪</span>
            {/if}
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-[15px] font-bold text-[var(--skin-text)] truncate leading-snug">
              {ctxTrack.title}
            </div>
            <div class="text-[13px] text-[var(--chat-meta-color)] truncate mt-0.5 leading-snug">
              {metaSubtitle}
            </div>
          </div>
          <button
            type="button"
            class="chat-drawer-close-btn shrink-0"
            aria-label="关闭菜单"
            onclick={() => mp.closeTrackContextMenu()}
          >
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div class="chat-mobile-sheet-controls flex flex-col gap-2">
          <!-- 1. 播放 / 队列操作组 -->
          {#if ctxSource === "queue" && ctxQueueEntry}
            {@const votes = ctxQueueEntry.playVotes ?? []}
            {@const voted = Boolean(session.currentUser && votes.includes(session.currentUser.userKey))}
            {@const direct = !mp.currentPlay || mp.canDirectSkip}
            {@const isSwitching = mp.switchingQueueUid === ctxQueueEntry.uid}
            <button
              type="button"
              disabled={isSwitching || music.isSkippingTrack}
              class="chat-mobile-sheet-action-btn is-large is-accent"
              onclick={() => {
                const uid = ctxQueueEntry.uid;
                mp.closeTrackContextMenu();
                mp.handlePlayQueuedAction(uid);
              }}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              <span>
                {isSwitching
                  ? "正在切歌…"
                  : direct
                    ? "立即切到这首"
                    : voted
                      ? `取消投票切歌 (${votes.length}/2)`
                      : `投票切到这首 (${votes.length}/2)`}
              </span>
            </button>

            {#if mp.canRemoveEntry(ctxQueueEntry)}
              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large is-danger"
                onclick={() => {
                  const uid = ctxQueueEntry.uid;
                  mp.closeTrackContextMenu();
                  engine.removeQueue(uid);
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>移出待播队列</span>
              </button>
            {/if}

            {#if ctxRequesterKey && ctxRequesterKey !== "system:fallback"}
              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closeTrackContextMenu();
                  mp.openRequesterProfile(ctxRequesterKey, ctxRequesterName || "房友");
                }}
              >
                <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <span>查看点歌人资料{ctxRequesterName ? `（${ctxRequesterName}）` : ""}</span>
              </button>
            {/if}
          {:else if ctxSource === "rotation" && ctxRotationItem}
            <button
              type="button"
              disabled={Boolean(music.rotationAction?.pending) || music.isSkippingTrack}
              class="chat-mobile-sheet-action-btn is-large is-accent"
              onclick={() => {
                const rot = ctxRotationItem;
                mp.closeTrackContextMenu();
                void engine.playRotationTrack(rot);
              }}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              <span>立即播放这首</span>
            </button>

            {#if ctxPlaylistId}
              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closeTrackContextMenu();
                  mp.openPlaylistFromPlayer(ctxPlaylistId);
                }}
              >
                <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
                <span>查看来源歌单{ctxPlaylistTitle ? `《${ctxPlaylistTitle}》` : ""}</span>
              </button>
            {/if}

            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large is-warning"
              onclick={() => {
                const rot = ctxRotationItem;
                mp.closeTrackContextMenu();
                mp.handleRemoveRotationTrackAction(rot);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>从本轮轮播移除</span>
            </button>
          {:else if ctxSource === "player" || ctxSource === "mini-player"}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large is-accent"
              onclick={() => {
                mp.closeTrackContextMenu();
                mp.toggleListen();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                {#if mp.isListening}
                  <path d="M11 5 6 9H2v6h4l5 4V5Z" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                {:else}
                  <path d="M11 5 6 9H2v6h4l5 4V5Z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                {/if}
              </svg>
              <span>{mp.isListening ? "停止收听" : "开启收听"}</span>
            </button>

            {#if mp.currentPlay}
              <button
                type="button"
                disabled={music.isSkippingTrack}
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closeTrackContextMenu();
                  if (mp.canDirectSkip) engine.skipTrack();
                  else engine.voteSkip();
                }}
              >
                <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="m5 5 10 7-10 7V5Zm14 0v14" />
                </svg>
                <span>
                  {mp.canDirectSkip
                    ? "下一曲"
                    : mp.hasVotedSkip
                      ? `取消投票切歌 (${voteCount}/${voteThreshold})`
                      : `投票切歌 (${voteCount}/${voteThreshold})`}
                </span>
              </button>
            {/if}

            {#if ctxRequesterKey && ctxRequesterKey !== "system:fallback"}
              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closeTrackContextMenu();
                  mp.openRequesterProfile(ctxRequesterKey, ctxRequesterName || "房友");
                }}
              >
                <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <span>查看点歌人资料{ctxRequesterName ? `（${ctxRequesterName}）` : ""}</span>
              </button>
            {:else if ctxPlaylistId}
              <button
                type="button"
                class="chat-mobile-sheet-action-btn is-large"
                onclick={() => {
                  mp.closeTrackContextMenu();
                  mp.openPlaylistFromPlayer(ctxPlaylistId);
                }}
              >
                <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
                <span>查看轮播来源歌单{ctxPlaylistTitle ? `《${ctxPlaylistTitle}》` : ""}</span>
              </button>
            {/if}
          {:else if !ctxIsCurrent && !(ctxIsQueued && !mp.canToggleCatalogTrack(ctxTrack))}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large {ctxIsQueued ? 'is-danger' : 'is-accent'}"
              onclick={(e) => {
                const target = ctxTrack;
                const anchor = e.currentTarget;
                mp.closeTrackContextMenu();
                mp.handleToggleQueueTrack(target, anchor);
              }}
            >
              {#if ctxIsQueued}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>移出待播队列</span>
              {:else}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>加入待播队列</span>
              {/if}
            </button>
          {/if}

          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-large"
            onclick={() => {
              const target = ctxTrack;
              mp.closeTrackContextMenu();
              void mp.previewTrackPrivately(target);
            }}
          >
            <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              {#if ctxIsPrivatePlaying}
                <rect x="6" y="4" width="4" height="16" />
                <rect x="14" y="4" width="4" height="16" />
              {:else}
                <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
              {/if}
            </svg>
            <span>{ctxIsPrivatePlaying ? "暂停试听（仅自己）" : "私密试听（不影响房间）"}</span>
          </button>

          <!-- 2. 互动与发现组 -->
          <div class="h-px bg-[var(--chat-divider-color)] my-0.5"></div>

          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-large"
            onclick={() => {
              const target = ctxTrack;
              mp.closeTrackContextMenu();
              void mp.handleToggleFavoriteTrack(target);
            }}
          >
            <svg class={ctxIsFav ? "text-amber-400" : "text-[var(--skin-accent)]"} viewBox="0 0 24 24" fill={ctxIsFav ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polygon points="12 1.9 14.35 9.15 21.95 9.15 15.8 13.62 18.15 20.87 12 16.39 5.85 20.87 8.2 13.62 2.05 9.15 9.65 9.15" />
            </svg>
            <span>{ctxIsFav ? "取消收藏" : "收藏歌曲"}</span>
          </button>

          <button
            type="button"
            disabled={mp.sharingIds.includes(ctxTrack.id)}
            class="chat-mobile-sheet-action-btn is-large"
            onclick={() => {
              const target = ctxTrack;
              mp.closeTrackContextMenu();
              void mp.shareFromPanel(target, false);
            }}
          >
            <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
            </svg>
            <span>{mp.sharingIds.includes(ctxTrack.id) ? "正在准备分享…" : "分享到聊天室"}</span>
          </button>

          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-large"
            onclick={() => {
              const query = [ctxTrack.title, hasValidArtist ? ctxArtist : ""].filter(Boolean).join(" ");
              mp.closeTrackContextMenu();
              mp.searchTrackInPanel(query);
            }}
          >
            <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <span>换音源搜这首歌</span>
          </button>

          {#if hasValidArtist}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                const artist = ctxArtist;
                mp.closeTrackContextMenu();
                mp.searchTrackInPanel(artist);
              }}
            >
              <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>搜索歌手「{ctxArtist}」</span>
            </button>
          {/if}

          {#if ctxSource === "history" && ctxRequesterKey && ctxRequesterKey !== "system:fallback"}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                mp.closeTrackContextMenu();
                mp.openRequesterProfile(ctxRequesterKey, ctxRequesterName || "房友");
              }}
            >
              <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>查看点歌人资料{ctxRequesterName ? `（${ctxRequesterName}）` : ""}</span>
            </button>
          {/if}

          {#if ctxFavoriters.length > 0}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              aria-expanded={showInlineFavoriters}
              onclick={() => {
                showInlineFavoriters = !showInlineFavoriters;
              }}
            >
              <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span>查看收藏成员（{ctxFavCount} 人）</span>
            </button>

            {#if showInlineFavoriters}
              <div class="rounded-xl border border-[var(--skin-line)] bg-[var(--skin-rail)] p-2 flex flex-col gap-1 max-h-48 overflow-y-auto custom-scrollbar">
                {#each ctxFavoriters as person (person.userKey)}
                  <button
                    type="button"
                    disabled={!person.userKey}
                    class="flex items-center gap-2.5 w-full min-h-[44px] px-2.5 py-2 rounded-lg border-none bg-transparent text-[var(--skin-text)] text-[14.5px] font-medium text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                    onclick={() => {
                      mp.closeTrackContextMenu();
                      engine.openUserProfile({
                        userKey: person.userKey,
                        name: person.userName || "成员",
                        avatar: person.userAvatar,
                      });
                    }}
                  >
                    <ChatAvatar src={person.userAvatar} name={person.userName || "成员"} size="sm" />
                    <span class="truncate flex-1">{person.userName || "成员"}</span>
                  </button>
                {/each}
              </div>
            {/if}
          {/if}

          <!-- 3. 信息与外链组 -->
          <div class="h-px bg-[var(--chat-divider-color)] my-0.5"></div>

          {#if ctxExternalHref}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                const href = ctxExternalHref;
                mp.closeTrackContextMenu();
                window.open(href, "_blank", "noopener,noreferrer");
              }}
            >
              <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M15 3h6v6" />
                <path d="M10 14 21 3" />
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
              <span>前往原平台查看</span>
            </button>

            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                const href = ctxExternalHref;
                mp.closeTrackContextMenu();
                void mp.copyTextWithNotice(href, "原曲链接");
              }}
            >
              <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              <span>复制原曲链接</span>
            </button>
          {/if}

          {#if ctxTrack.cover}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                const target = ctxTrack;
                mp.closeTrackContextMenu();
                mp.openTrackCoverLightbox(target);
              }}
            >
              <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <polyline points="21 15 16 10 5 21" />
              </svg>
              <span>查看大图封面</span>
            </button>
          {/if}

          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-large"
            onclick={() => {
              const target = ctxTrack;
              mp.closeTrackContextMenu();
              void mp.copyTrackInfo(target);
            }}
          >
            <svg class="text-[var(--skin-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
            <span>复制歌名与歌手</span>
          </button>
        </div>
      </div>
    </dialog>
  {:else}
    {#key `${ctx.rawX}-${ctx.rawY}-${ctxTrack.id}-${ctxSource ?? ""}`}
      <div
        use:mountDesktopMenu
        data-track-context-menu
        role="menu"
        aria-label={`歌曲操作：${ctxTrack.title}`}
        class="chat-context-menu w-56"
        style="left: {posX}px; top: {posY}px;"
        oncontextmenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div class="chat-context-menu-header">
          <div class="chat-context-menu-title text-[12.5px]!">{ctxTrack.title}</div>
          <div class="chat-context-menu-subtitle text-[11.5px]!">{ctxArtist || "未知歌手"}</div>
        </div>

        <!-- 1. 播放 / 队列操作组 -->
        {#if ctxSource === "queue" && ctxQueueEntry}
          {@const votes = ctxQueueEntry.playVotes ?? []}
          {@const voted = Boolean(session.currentUser && votes.includes(session.currentUser.userKey))}
          {@const direct = !mp.currentPlay || mp.canDirectSkip}
          {@const isSwitching = mp.switchingQueueUid === ctxQueueEntry.uid}
          <button
            type="button"
            role="menuitem"
            disabled={isSwitching || music.isSkippingTrack}
            class="chat-context-menu-item is-accent"
            onclick={() => {
              const uid = ctxQueueEntry.uid;
              mp.closeTrackContextMenu();
              mp.handlePlayQueuedAction(uid);
            }}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            <span>
              {isSwitching
                ? "正在切歌…"
                : direct
                  ? "立即切到这首"
                  : voted
                    ? `取消投票 (${votes.length}/2)`
                    : `投票切到这首 (${votes.length}/2)`}
            </span>
          </button>

          {#if mp.canRemoveEntry(ctxQueueEntry)}
            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item is-danger"
              onclick={() => {
                const uid = ctxQueueEntry.uid;
                mp.closeTrackContextMenu();
                engine.removeQueue(uid);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>移出待播队列</span>
            </button>
          {/if}

          {#if ctxRequesterKey && ctxRequesterKey !== "system:fallback"}
            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item"
              onclick={() => {
                mp.closeTrackContextMenu();
                mp.openRequesterProfile(ctxRequesterKey, ctxRequesterName || "房友");
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>查看点歌人资料</span>
            </button>
          {/if}
        {:else if ctxSource === "rotation" && ctxRotationItem}
          <button
            type="button"
            role="menuitem"
            disabled={Boolean(music.rotationAction?.pending) || music.isSkippingTrack}
            class="chat-context-menu-item is-accent"
            onclick={() => {
              const rot = ctxRotationItem;
              mp.closeTrackContextMenu();
              void engine.playRotationTrack(rot);
            }}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            <span>立即播放这首</span>
          </button>

          {#if ctxPlaylistId}
            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item"
              onclick={() => {
                mp.closeTrackContextMenu();
                mp.openPlaylistFromPlayer(ctxPlaylistId);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
              <span>查看来源歌单</span>
            </button>
          {/if}

          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item is-warning"
            onclick={() => {
              const rot = ctxRotationItem;
              mp.closeTrackContextMenu();
              mp.handleRemoveRotationTrackAction(rot);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>从本轮轮播移除</span>
          </button>
        {:else if ctxSource === "player" || ctxSource === "mini-player"}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item is-accent"
            onclick={() => {
              mp.closeTrackContextMenu();
              mp.toggleListen();
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              {#if mp.isListening}
                <path d="M11 5 6 9H2v6h4l5 4V5Z" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              {:else}
                <path d="M11 5 6 9H2v6h4l5 4V5Z" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              {/if}
            </svg>
            <span>{mp.isListening ? "停止收听" : "开启收听"}</span>
          </button>

          {#if mp.currentPlay}
            <button
              type="button"
              role="menuitem"
              disabled={music.isSkippingTrack}
              class="chat-context-menu-item"
              onclick={() => {
                mp.closeTrackContextMenu();
                if (mp.canDirectSkip) engine.skipTrack();
                else engine.voteSkip();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m5 5 10 7-10 7V5Zm14 0v14" />
              </svg>
              <span>
                {mp.canDirectSkip
                  ? "下一曲"
                  : mp.hasVotedSkip
                    ? `取消投票切歌 (${voteCount}/${voteThreshold})`
                    : `投票切歌 (${voteCount}/${voteThreshold})`}
              </span>
            </button>
          {/if}

          {#if ctxRequesterKey && ctxRequesterKey !== "system:fallback"}
            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item"
              onclick={() => {
                mp.closeTrackContextMenu();
                mp.openRequesterProfile(ctxRequesterKey, ctxRequesterName || "房友");
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>查看点歌人资料</span>
            </button>
          {:else if ctxPlaylistId}
            <button
              type="button"
              role="menuitem"
              class="chat-context-menu-item"
              onclick={() => {
                mp.closeTrackContextMenu();
                mp.openPlaylistFromPlayer(ctxPlaylistId);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
              <span>查看轮播来源歌单</span>
            </button>
          {/if}
        {:else if !ctxIsCurrent && !(ctxIsQueued && !mp.canToggleCatalogTrack(ctxTrack))}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item {ctxIsQueued ? 'is-danger' : 'is-accent'}"
            onclick={(e) => {
              const target = ctxTrack;
              const anchor = e.currentTarget;
              mp.closeTrackContextMenu();
              mp.handleToggleQueueTrack(target, anchor);
            }}
          >
            {#if ctxIsQueued}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>移出待播队列</span>
            {:else}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>加入待播队列</span>
            {/if}
          </button>
        {/if}

        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const target = ctxTrack;
            mp.closeTrackContextMenu();
            void mp.previewTrackPrivately(target);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            {#if ctxIsPrivatePlaying}
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            {:else}
              <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
              <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
            {/if}
          </svg>
          <span>{ctxIsPrivatePlaying ? "暂停私密试听" : "私密试听（仅自己）"}</span>
        </button>

        <div class="chat-context-menu-divider"></div>

        <!-- 2. 互动与发现组 -->
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const target = ctxTrack;
            mp.closeTrackContextMenu();
            void mp.handleToggleFavoriteTrack(target);
          }}
        >
          <svg class={ctxIsFav ? "text-amber-400 opacity-100!" : ""} viewBox="0 0 24 24" fill={ctxIsFav ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="12 1.9 14.35 9.15 21.95 9.15 15.8 13.62 18.15 20.87 12 16.39 5.85 20.87 8.2 13.62 2.05 9.15 9.65 9.15" />
          </svg>
          <span>{ctxIsFav ? "取消收藏" : "收藏歌曲"}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          disabled={mp.sharingIds.includes(ctxTrack.id)}
          onclick={() => void mp.shareFromPanel(ctxTrack, true)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="18" cy="5" r="3" />
            <circle cx="6" cy="12" r="3" />
            <circle cx="18" cy="19" r="3" />
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
          </svg>
          <span>{mp.sharingIds.includes(ctxTrack.id) ? "正在准备分享…" : "分享到聊天室"}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const query = [ctxTrack.title, hasValidArtist ? ctxArtist : ""].filter(Boolean).join(" ");
            mp.closeTrackContextMenu();
            mp.searchTrackInPanel(query);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <span>换音源搜这首歌</span>
        </button>

        {#if hasValidArtist}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const artist = ctxArtist;
              mp.closeTrackContextMenu();
              mp.searchTrackInPanel(artist);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>搜索该歌手</span>
          </button>
        {/if}

        {#if ctxSource === "history" && ctxRequesterKey && ctxRequesterKey !== "system:fallback"}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              mp.closeTrackContextMenu();
              mp.openRequesterProfile(ctxRequesterKey, ctxRequesterName || "房友");
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>查看点歌人资料</span>
          </button>
        {/if}

        {#if ctxFavoriters.length > 0}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const openFn = ctxContext?.onOpenFavoriters;
              mp.closeTrackContextMenu();
              openFn?.();
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            <span>查看收藏成员（{ctxFavCount}）</span>
          </button>
        {/if}

        <div class="chat-context-menu-divider"></div>

        <!-- 3. 信息与外链组 -->
        {#if ctxExternalHref}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const href = ctxExternalHref;
              mp.closeTrackContextMenu();
              window.open(href, "_blank", "noopener,noreferrer");
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M15 3h6v6" />
              <path d="M10 14 21 3" />
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
            <span>前往原平台查看</span>
          </button>

          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const href = ctxExternalHref;
              mp.closeTrackContextMenu();
              void mp.copyTextWithNotice(href, "原曲链接");
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span>复制原曲链接</span>
          </button>
        {/if}

        {#if ctxTrack.cover}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const target = ctxTrack;
              mp.closeTrackContextMenu();
              mp.openTrackCoverLightbox(target);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            <span>查看大图封面</span>
          </button>
        {/if}

        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const target = ctxTrack;
            mp.closeTrackContextMenu();
            void mp.copyTrackInfo(target);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
          <span>复制歌名与歌手</span>
        </button>
      </div>
    {/key}
  {/if}
{/if}
