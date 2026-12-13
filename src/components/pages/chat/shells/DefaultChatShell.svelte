<script lang="ts">
import { onDestroy, tick } from "svelte";
import {
	getCachedAiAssistantIdentity,
	matchesAiAssistantSeed,
	peekCachedAiAssistantIdentity,
} from "../aiAssistantAdminClient";
import ChatInterconnectPopover from "../ChatInterconnectPopover.svelte";
import ChatModal from "../ChatModal.svelte";
import ChatUserDetailSkeleton from "../ChatUserDetailSkeleton.svelte";
import ChatWindow from "../ChatWindow.svelte";
import { trackBgImgAspectRatio } from "../chatAppearance";
import { readStoredWalineToken } from "../chatClient";
import { positionChatFloating } from "../chatFloating";
import { privateMusic } from "../chatPrivateMusic.svelte";
import { attachEdgeSwipeOpen, attachSwipeDismiss } from "../chatSwipeDismiss";
import { formatPlatformLabel } from "../playlistClient";
import RoomPanel from "../RoomPanel.svelte";
import { formatClockSeconds } from "../services/format";
import { useChat } from "../stores/chatContext.svelte";
import {
	describeVersionDifference,
	describeVersionDuration,
} from "../stores/chatMusicStore.svelte";
import {
	MAX_INSPECTOR_SPLIT_RATIO,
	MIN_INSPECTOR_SPLIT_RATIO,
} from "../stores/chatSession.svelte";
import { formatCandidateMentionName } from "../window/windowHelpers";

interface Props {
	forceSplitLayout?: boolean;
}

const { forceSplitLayout = false }: Props = $props();

const { config, theme, session, room, music, engine } = useChat();

const isLazyAiDetailSeed = $derived.by(() => {
	if (!session.showUserDetailModal || !session.userDetailSeed) {
		return false;
	}
	const token = (session.walineToken || readStoredWalineToken()).trim();
	const cached = peekCachedAiAssistantIdentity(
		config.normalizedChatServer,
		token,
	);
	return Boolean(
		cached?.available &&
			cached.botId &&
			matchesAiAssistantSeed(
				cached.botId,
				session.userDetailSeed.userKey,
				session.userDetailSeed.matrixId,
			),
	);
});

$effect(() => {
	const isAdmin = Boolean(session.currentUser?.isAdmin);
	const serverUrl = config.normalizedChatServer;
	const token = (session.walineToken || readStoredWalineToken()).trim();
	if (!isAdmin || !serverUrl) return;
	const controller = new AbortController();
	void getCachedAiAssistantIdentity(serverUrl, token, controller.signal).catch(
		() => {
			// 预热失败时保持静默，打开弹窗时仍会自动校验
		},
	);
	return () => {
		controller.abort();
	};
});

const isEffectiveSplit = $derived(
	!session.isMobileLayout &&
		(forceSplitLayout ||
			session.isSplitLayout ||
			session.shouldCollapseLeftForInspector),
);

let stageEl: HTMLDivElement | null = $state(null);
let centerPanelEl: HTMLDivElement | null = $state(null);
let inspectorPanelEl: HTMLDivElement | null = $state(null);
let resizerEl: HTMLDivElement | null = $state(null);
let resizerBadgeEl: HTMLSpanElement | null = $state(null);
let rightPanelEl: HTMLDivElement | null = $state(null);
let roomPanelEl: HTMLDivElement | undefined = $state(undefined);
let splitRoomTrigger: HTMLButtonElement | undefined;
let previousMobileDrawer: "none" | "room" | "music" = "none";

const MIN_CENTER_SPLIT_PX = 360;
const MIN_INSPECTOR_SPLIT_PX = 280;
let resizeFrameId: number | null = null;
let pendingResizeRatio: number | null = null;
let activeResizeCleanup: ((cancelled: boolean) => void) | null = null;

function clampRatioForWidth(ratio: number, combinedWidth: number): number {
	const safeRatio = Number.isFinite(ratio)
		? ratio
		: session.inspectorSplitRatio;
	const baseClamped = Math.min(
		MAX_INSPECTOR_SPLIT_RATIO,
		Math.max(MIN_INSPECTOR_SPLIT_RATIO, safeRatio),
	);
	if (combinedWidth <= MIN_CENTER_SPLIT_PX + MIN_INSPECTOR_SPLIT_PX) {
		return baseClamped;
	}
	const minForScreen = Math.max(
		MIN_INSPECTOR_SPLIT_RATIO,
		MIN_INSPECTOR_SPLIT_PX / combinedWidth,
	);
	const maxForScreen = Math.min(
		MAX_INSPECTOR_SPLIT_RATIO,
		1 - MIN_CENTER_SPLIT_PX / combinedWidth,
	);
	if (minForScreen > maxForScreen) return baseClamped;
	return Math.min(maxForScreen, Math.max(minForScreen, baseClamped));
}

function applySplitRatioToDom(ratio: number) {
	const inspectorGrow = (ratio * 100).toFixed(3);
	const centerGrow = ((1 - ratio) * 100).toFixed(3);
	if (centerPanelEl) centerPanelEl.style.flexGrow = centerGrow;
	if (inspectorPanelEl) inspectorPanelEl.style.flexGrow = inspectorGrow;
	const sidePct = Math.round(ratio * 100);
	const mainPct = 100 - sidePct;
	resizerEl?.setAttribute("aria-valuenow", String(sidePct));
	if (resizerBadgeEl) {
		resizerBadgeEl.textContent = `${mainPct}% : ${sidePct}%`;
	}
}

function cancelScheduledInspectorResize() {
	if (resizeFrameId !== null) {
		cancelAnimationFrame(resizeFrameId);
		resizeFrameId = null;
	}
	pendingResizeRatio = null;
}

function stopActiveInspectorResize(cancelled = false) {
	if (activeResizeCleanup) {
		activeResizeCleanup(cancelled);
		return;
	}
	cancelScheduledInspectorResize();
	session.isInspectorResizing = false;
}

function startInspectorResize(
	event: PointerEvent & { currentTarget: HTMLDivElement },
) {
	if (event.button !== 0 || !centerPanelEl || !inspectorPanelEl) return;
	const combinedWidth =
		centerPanelEl.getBoundingClientRect().width +
		inspectorPanelEl.getBoundingClientRect().width;
	const startInspectorWidth = inspectorPanelEl.getBoundingClientRect().width;
	if (combinedWidth <= 0) return;

	event.preventDefault();
	stopActiveInspectorResize(true);

	const target = event.currentTarget;
	const pointerId = event.pointerId;
	const startX = event.clientX;
	const startRatio = clampRatioForWidth(
		startInspectorWidth / combinedWidth,
		combinedWidth,
	);
	let currentRatio = startRatio;

	try {
		target.setPointerCapture(pointerId);
	} catch {
		// Ignore capture failures on synthetic or unsupported pointers
	}

	session.isInspectorResizing = true;

	const flushResizeFrame = () => {
		resizeFrameId = null;
		if (pendingResizeRatio === null) return;
		currentRatio = pendingResizeRatio;
		pendingResizeRatio = null;
		applySplitRatioToDom(currentRatio);
	};

	const onPointerMove = (moveEvent: PointerEvent) => {
		if (moveEvent.pointerId !== pointerId) return;
		const dx = moveEvent.clientX - startX;
		const rawRatio = (startInspectorWidth - dx) / combinedWidth;
		pendingResizeRatio = clampRatioForWidth(rawRatio, combinedWidth);
		if (resizeFrameId === null) {
			resizeFrameId = requestAnimationFrame(flushResizeFrame);
		}
	};

	const finish = (cancelled: boolean) => {
		window.removeEventListener("pointermove", onPointerMove);
		window.removeEventListener("pointerup", onPointerUp);
		window.removeEventListener("pointercancel", onPointerCancel);
		window.removeEventListener("blur", onWindowBlur);
		window.removeEventListener("keydown", onWindowKeydown, true);
		try {
			if (target.hasPointerCapture(pointerId)) {
				target.releasePointerCapture(pointerId);
			}
		} catch {
			// Ignore capture release failures
		}
		activeResizeCleanup = null;
		const finalRatio = pendingResizeRatio ?? currentRatio;
		cancelScheduledInspectorResize();
		session.isInspectorResizing = false;
		if (cancelled) {
			applySplitRatioToDom(session.inspectorSplitRatio);
		} else {
			applySplitRatioToDom(finalRatio);
			session.setInspectorSplitRatio(finalRatio, true);
		}
	};

	const onPointerUp = (upEvent: PointerEvent) => {
		if (upEvent.pointerId !== pointerId) return;
		finish(false);
	};

	const onPointerCancel = (cancelEvent: PointerEvent) => {
		if (cancelEvent.pointerId !== pointerId) return;
		finish(true);
	};

	const onWindowBlur = () => {
		finish(true);
	};

	const onWindowKeydown = (keyEvent: KeyboardEvent) => {
		if (keyEvent.key === "Escape") {
			keyEvent.preventDefault();
			finish(true);
		}
	};

	activeResizeCleanup = finish;
	window.addEventListener("pointermove", onPointerMove);
	window.addEventListener("pointerup", onPointerUp);
	window.addEventListener("pointercancel", onPointerCancel);
	window.addEventListener("blur", onWindowBlur);
	window.addEventListener("keydown", onWindowKeydown, true);
}

function handleResizerKeydown(event: KeyboardEvent) {
	const combinedWidth =
		centerPanelEl && inspectorPanelEl
			? centerPanelEl.getBoundingClientRect().width +
				inspectorPanelEl.getBoundingClientRect().width
			: 0;
	if (event.key === "ArrowLeft") {
		event.preventDefault();
		const next = clampRatioForWidth(
			session.inspectorSplitRatio + 0.02,
			combinedWidth,
		);
		session.setInspectorSplitRatio(next, true);
	} else if (event.key === "ArrowRight") {
		event.preventDefault();
		const next = clampRatioForWidth(
			session.inspectorSplitRatio - 0.02,
			combinedWidth,
		);
		session.setInspectorSplitRatio(next, true);
	} else if (event.key === "Home" || event.key === "Enter") {
		event.preventDefault();
		session.resetInspectorSplitRatio();
	}
}

$effect.pre(() => {
	const next = session.mobileDrawer;
	if (
		session.isMobileLayout &&
		previousMobileDrawer !== "none" &&
		next === "none"
	) {
		const panel = document.querySelector(
			`.chat-panel-${previousMobileDrawer === "room" ? "left" : "right"}`,
		);
		if (
			panel?.contains(document.activeElement) &&
			!document.querySelector(".chat-modal-backdrop")
		) {
			const label =
				previousMobileDrawer === "room"
					? "打开房间与成员抽屉"
					: "打开点歌与听歌抽屉";
			document
				.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
				?.focus({ preventScroll: true });
		}
	}
	previousMobileDrawer = next;
});

$effect(() => {
	if (!session.isMobileLayout || session.mobileDrawer === "none") return;
	function closeOnEscape(event: KeyboardEvent) {
		if (
			event.key === "Escape" &&
			!event.defaultPrevented &&
			!event.isComposing &&
			!document.querySelector(".chat-modal-backdrop")
		) {
			event.preventDefault();
			session.mobileDrawer = "none";
		}
	}
	document.addEventListener("keydown", closeOnEscape);
	return () => document.removeEventListener("keydown", closeOnEscape);
});

$effect(() => {
	if (!isEffectiveSplit) session.splitRoomOpen = false;
});

$effect(() => {
	if (
		session.inspectorPlacement !== "center" &&
		session.inspectorUnreadMainCount > 0
	) {
		session.inspectorUnreadMainCount = 0;
	}
});

$effect(() => {
	if (session.inspectorPlacement !== "split") {
		stopActiveInspectorResize(true);
	}
});

onDestroy(() => {
	stopActiveInspectorResize(true);
});

function closeSplitRoom(restoreFocus = false) {
	if (!session.splitRoomOpen) return;
	session.splitRoomOpen = false;
	if (restoreFocus) splitRoomTrigger?.focus({ preventScroll: true });
}

async function toggleSplitRoom(
	event: MouseEvent & { currentTarget: HTMLButtonElement },
) {
	if (session.splitRoomOpen) {
		closeSplitRoom(true);
		return;
	}
	splitRoomTrigger = event.currentTarget;
	session.splitRoomOpen = true;
	if (event.detail === 0) {
		await tick();
		if (isEffectiveSplit && session.splitRoomOpen) {
			roomPanelEl
				?.querySelector<HTMLButtonElement>(".chat-split-room-close")
				?.focus({ preventScroll: true });
		}
	}
}

$effect(() => {
	if (!isEffectiveSplit || !session.splitRoomOpen) return;

	function handleOutsidePointer(event: PointerEvent) {
		if (
			event.target instanceof Element &&
			!roomPanelEl?.contains(event.target) &&
			!splitRoomTrigger?.contains(event.target) &&
			!event.target.closest(".chat-modal-backdrop")
		) {
			closeSplitRoom();
		}
	}

	function handleEscape(event: KeyboardEvent) {
		if (
			event.key === "Escape" &&
			!event.defaultPrevented &&
			!event.isComposing &&
			!document.querySelector(".chat-modal-backdrop")
		) {
			closeSplitRoom(true);
		}
	}

	document.addEventListener("pointerdown", handleOutsidePointer, true);
	document.addEventListener("keydown", handleEscape);
	return () => {
		document.removeEventListener("pointerdown", handleOutsidePointer, true);
		document.removeEventListener("keydown", handleEscape);
	};
});

$effect(() => {
	const stage = stageEl;
	if (!stage) return;
	return attachEdgeSwipeOpen(stage, {
		isActive: () =>
			session.isMobileLayout &&
			session.mobileDrawer === "none" &&
			!document.querySelector(".chat-modal-backdrop, .fancybox__container"),
		onOpenLeft: () => {
			session.mobileDrawer = "room";
		},
		onOpenRight: () => {
			session.mobileDrawer = "music";
		},
	});
});

$effect(() => {
	const panel = roomPanelEl;
	if (!panel) return;
	return attachSwipeDismiss(panel, {
		axis: "x",
		direction: -1,
		isActive: () =>
			((session.isMobileLayout && session.mobileDrawer === "room") ||
				(isEffectiveSplit && session.splitRoomOpen)) &&
			!document.querySelector(".chat-modal-backdrop, .fancybox__container"),
		onDrag: (offsetPx, progress) => {
			session.isDrawerDragging = true;
			session.drawerDragTarget =
				isEffectiveSplit && session.splitRoomOpen ? "split-room" : "room";
			session.drawerDragX = offsetPx;
			session.drawerDragProgress = progress;
		},
		onDismiss: () => {
			const wasSplit = isEffectiveSplit && session.splitRoomOpen;
			session.resetDrawerDrag();
			if (wasSplit) {
				closeSplitRoom();
			} else {
				session.mobileDrawer = "none";
			}
		},
		onCancel: () => session.resetDrawerDrag(),
	});
});

$effect(() => {
	const panel = rightPanelEl;
	if (!panel) return;
	return attachSwipeDismiss(panel, {
		axis: "x",
		direction: 1,
		isActive: () =>
			session.isMobileLayout &&
			session.mobileDrawer === "music" &&
			!document.querySelector(".chat-modal-backdrop, .fancybox__container"),
		onDrag: (offsetPx, progress) => {
			session.isDrawerDragging = true;
			session.drawerDragTarget = "music";
			session.drawerDragX = offsetPx;
			session.drawerDragProgress = progress;
		},
		onDismiss: () => {
			session.resetDrawerDrag();
			session.mobileDrawer = "none";
		},
		onCancel: () => session.resetDrawerDrag(),
	});
});

function handleVersionPopoverKeys(event: KeyboardEvent) {
	if (
		event.key !== "Escape" ||
		music.rotationAction?.pending ||
		!(event.target instanceof Node)
	) {
		return;
	}
	if (
		!music.versionPopover?.contains(event.target) &&
		!music.versionAnchor?.contains(event.target)
	) {
		return;
	}
	music.closeRotationOffer();
}

function placeVersionPopover(node: HTMLDivElement, anchor?: HTMLElement) {
	function place(reference?: HTMLElement) {
		const layer =
			reference?.closest('[role="dialog"]') ??
			document.getElementById("chat-modal-layer");
		if (layer && node.parentElement !== layer) layer.appendChild(node);
	}
	place(anchor);
	return { update: place, destroy: () => node.remove() };
}

function placeGlobalToast(node: HTMLDivElement) {
	document.body.appendChild(node);
	return {
		destroy() {
			node.remove();
		},
	};
}
</script>

<svelte:window onkeydown={handleVersionPopoverKeys} />

<div class="flex flex-col h-full w-full min-h-0">
  <div
    class="chat-mobile-stage flex flex-1 min-h-0 gap-0"
    bind:this={stageEl}
    bind:contentRect={session.stageContentRect}
    data-chat-split-layout={isEffectiveSplit ? "" : undefined}
    data-chat-inspector-split={session.inspectorPlacement === "split" ? "" : undefined}
    data-chat-inspector-resizing={session.isInspectorResizing ? "" : undefined}
  >
    {#if session.mobileDrawer !== "none"}
      <button
        type="button"
        class="chat-mobile-drawer-backdrop md:hidden"
        class:chat-drawer-dragging={session.isDrawerDragging}
        style:opacity={session.drawerBackdropOpacity}
        aria-label="关闭侧边抽屉"
        onclick={() => (session.mobileDrawer = "none")}
      ></button>
    {/if}

    <div
      class="chat-panel chat-panel-left {session.mobileDrawer === 'room' ? 'mobile-drawer-open' : ''}"
      class:chat-split-room-open={isEffectiveSplit && session.splitRoomOpen}
      class:chat-drawer-dragging={session.isDrawerDragging && (session.drawerDragTarget === "room" || session.drawerDragTarget === "split-room")}
      style:transform={session.drawerDragTarget === "room" || session.drawerDragTarget === "split-room"
        ? `translate3d(${session.drawerDragX}px, 0, 0)`
        : undefined}
      id={session.roomPanelId}
      bind:this={roomPanelEl}
      inert={(session.isMobileLayout && session.mobileDrawer !== "room") || (isEffectiveSplit && !session.splitRoomOpen)}
      ondragenter={(e) => theme.handleSidePanelDragEnter("left", e)}
      ondragover={(e) => theme.handleSidePanelDragOver("left", e)}
      ondragleave={(e) => theme.handleSidePanelDragLeave("left", e)}
      ondrop={(e) => void theme.handleSidePanelDrop("left", e, (msg) => session.showNotice(msg))}
    >
      <div class="chat-panel-bg-layer" aria-hidden="true">
        {#if theme.panelBgReady && theme.effectivePanelBgUrls.left}
          <img
            src={theme.effectivePanelBgUrls.left}
            alt=""
            loading="eager"
            fetchpriority="low"
            decoding="async"
            class="chat-panel-bg-img"
            use:trackBgImgAspectRatio={theme.effectivePanelBgUrls.left}
            style:display={theme.failedPanelBg.left ? "none" : undefined}
            onerror={() => theme.markPanelBgFailed("left")}
          />
        {/if}
        <div class="chat-panel-bg-scrim"></div>
      </div>
      {#if import.meta.env.DEV && theme.sideDragActive.left}
        <div class="chat-panel-dev-drop-overlay" role="presentation">
          <div class="chat-panel-dev-drop-box">
            <span class="text-xs font-bold text-[var(--skin-accent)]">松开替换为左侧面板壁纸</span>
            <span class="text-[11px] text-[var(--chat-meta-color)]">仅本地开发预览</span>
          </div>
        </div>
      {/if}
      <RoomPanel
        rooms={room.rooms}
        currentRoom={room.currentRoom}
        onlineMembers={room.onlineMembers}
        observers={room.observers}
        spectatorHistory={room.spectatorHistory}
        mentionMembers={room.mentionMembers}
        totalOnlineCount={room.totalOnlineCount}
        totalChatterCount={room.totalChatterCount}
        currentUser={session.currentUser}
        selfMuted={music.mobilePlaybackStatus.isMuted}
        selfPrivateListening={privateMusic.isPlaying && !privateMusic.isMuted && privateMusic.volume > 0}
        connectionState={session.connectionState}
        isWindowFocused={session.isEffectiveFocused}
        interconnectSites={engine.effectiveInterconnectSites}
        desktopNotificationEnabled={session.desktopNotificationEnabled}
        desktopNotificationMode={session.desktopNotificationMode}
        desktopNotificationPermission={session.desktopNotificationPermission}
        roomUnreadCounts={room.roomUnreadCounts}
        roomAvatars={room.roomAvatars}
        siteAvatar={config.siteAvatar}
        onRoomSelect={(roomId) => {
          closeSplitRoom(Boolean(roomPanelEl?.contains(document.activeElement)));
          engine.selectRoom(roomId);
        }}
        onCloseSplitRoom={isEffectiveSplit && session.splitRoomOpen
          ? () => closeSplitRoom(true)
          : session.isMobileLayout
            ? () => { session.mobileDrawer = "none"; }
            : undefined}
        onOpenUserProfile={(seed) => engine.openUserProfile(seed)}
        onMention={(name, userKey) => engine.mentionUser(name, userKey)}
        onNotify={(msg, tone) => session.showNotice(msg, tone)}
        onOpenProfile={() => (session.showProfileModal = true)}
        onOpenAuth={() => session.openAuthModal()}
        onToggleDesktopNotification={() => session.toggleDesktopNotification(config.normalizedChatServer)}
      />
    </div>

    <div class="chat-panel chat-center-workspace relative flex-1 min-w-0 min-h-0">
      <div class="chat-panel-bg-layer" aria-hidden="true">
        {#if theme.panelBgReady && theme.effectivePanelBgUrls.center}
          <img
            src={theme.effectivePanelBgUrls.center}
            alt=""
            loading="eager"
            fetchpriority="low"
            decoding="async"
            class="chat-panel-bg-img"
            use:trackBgImgAspectRatio={theme.effectivePanelBgUrls.center}
            style:display={theme.failedPanelBg.center ? "none" : undefined}
            onerror={() => theme.markPanelBgFailed("center")}
          />
        {/if}
        <div class="chat-panel-bg-scrim"></div>
      </div>

      <div
        bind:this={centerPanelEl}
        class="chat-panel-center relative flex flex-col min-w-0 min-h-0 mobile-active"
        style:flex-grow={session.inspectorPlacement === "split"
          ? ((1 - session.inspectorSplitRatio) * 100).toFixed(3)
          : undefined}
        inert={session.isMobileLayout && session.mobileDrawer !== "none"}
      >
        <div class="chat-panel-center-inner flex-1 min-h-0 w-full">
          <div
            class="flex-1 min-h-0 flex flex-col"
            class:hidden={session.centerViewMode === "stats" || session.inspectorPlacement === "center"}
          >
            <ChatWindow
              splitRoomPanelId={session.roomPanelId}
              splitRoomOpen={isEffectiveSplit && session.splitRoomOpen}
              onToggleSplitRoom={toggleSplitRoom}
            />
          </div>

          {#if session.centerViewMode === "stats"}
            <div class="relative z-1 flex-1 min-h-0 flex flex-col">
              {#if engine.ChatStatsViewComp}
                <engine.ChatStatsViewComp
                  active={true}
                  layoutMode="center"
                  initialRoom={room.currentRoom === "chat" ? "chat" : "interconnect"}
                  initialRange="all"
                  chatServerUrl={config.normalizedChatServer}
                  interconnectSites={engine.effectiveInterconnectSites}
                  stickerMap={room.stickerMap}
                  showBackButton={true}
                  unreadChatCount={session.statsUnreadCount}
                  onBackToChat={() => session.closeStatsView()}
                  onChangeLayoutMode={(mode) => session.handleStatsLayoutModeChange(mode)}
                  onOpenUserProfile={(seed) => engine.openUserProfile(seed)}
                />
              {:else}
                <div class="flex-1 min-h-0 flex items-center justify-center gap-2 text-sm text-[var(--chat-meta-color)]" role="status">
                  <svg class="w-5 h-5 animate-spin text-(--primary)" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" opacity="0.25"/><path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
                  <span>正在载入数据看板...</span>
                </div>
              {/if}
            </div>
          {:else if session.inspectorPlacement === "center"}
            <div class="relative z-1 flex-1 min-h-0 flex flex-col">
              {#if engine.ChatInspectorPanelComp}
                <engine.ChatInspectorPanelComp placement="center" />
              {:else}
                <div class="flex-1 min-h-0 flex items-center justify-center gap-2 text-sm text-[var(--chat-meta-color)]" role="status">
                  <svg class="w-5 h-5 animate-spin text-(--primary)" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" opacity="0.25"/><path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
                  <span>正在载入侧边栏...</span>
                </div>
              {/if}
            </div>
          {/if}
        </div>

        <ChatInterconnectPopover
          open={session.showInterconnect}
          sites={engine.effectiveInterconnectSites}
          onClose={() => (session.showInterconnect = false)}
        />
      </div>

      {#if session.inspectorPlacement === "split"}
        <div
          bind:this={resizerEl}
          class="chat-inspector-resizer cursor-col-resize"
          class:is-resizing={session.isInspectorResizing}
          role="separator"
          tabindex="0"
          aria-orientation="vertical"
          aria-label="调整主线聊天与侧边面板宽度比例（双击恢复 6:4）"
          aria-valuemin={Math.round(MIN_INSPECTOR_SPLIT_RATIO * 100)}
          aria-valuemax={Math.round(MAX_INSPECTOR_SPLIT_RATIO * 100)}
          aria-valuenow={Math.round(session.inspectorSplitRatio * 100)}
          onpointerdown={startInspectorResize}
          ondblclick={() => session.resetInspectorSplitRatio()}
          onkeydown={handleResizerKeydown}
        >
          <span class="chat-inspector-resizer-handle" aria-hidden="true"></span>
          {#if session.isInspectorResizing}
            {@const sidePct = Math.round(session.inspectorSplitRatio * 100)}
            {@const mainPct = 100 - sidePct}
            <span bind:this={resizerBadgeEl} class="chat-inspector-resizer-badge" aria-hidden="true">{mainPct}% : {sidePct}%</span>
          {/if}
        </div>

        <div
          bind:this={inspectorPanelEl}
          class="chat-panel-inspector"
          style:flex-grow={(session.inspectorSplitRatio * 100).toFixed(3)}
        >
          {#if engine.ChatInspectorPanelComp}
            <engine.ChatInspectorPanelComp placement="split" />
          {:else}
            <div class="relative z-1 flex-1 min-h-0 flex items-center justify-center gap-2 text-xs text-[var(--chat-meta-color)]" role="status">
              <svg class="w-5 h-5 animate-spin text-(--primary)" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" opacity="0.25"/><path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
              <span>正在载入线程面板...</span>
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <div
      bind:this={rightPanelEl}
      class="chat-panel chat-panel-right {session.mobileDrawer === 'music' ? 'mobile-drawer-open' : ''}"
      class:chat-drawer-dragging={session.isDrawerDragging && session.drawerDragTarget === "music"}
      style:transform={session.drawerDragTarget === "music"
        ? `translate3d(${session.drawerDragX}px, 0, 0)`
        : undefined}
      inert={session.isMobileLayout && session.mobileDrawer !== "music"}
      ondragenter={(e) => theme.handleSidePanelDragEnter("right", e)}
      ondragover={(e) => theme.handleSidePanelDragOver("right", e)}
      ondragleave={(e) => theme.handleSidePanelDragLeave("right", e)}
      ondrop={(e) => void theme.handleSidePanelDrop("right", e, (msg) => session.showNotice(msg))}
    >
      <div class="chat-panel-bg-layer" aria-hidden="true">
        {#if theme.panelBgReady && theme.effectivePanelBgUrls.right}
          <img
            src={theme.effectivePanelBgUrls.right}
            alt=""
            loading="eager"
            fetchpriority="low"
            decoding="async"
            class="chat-panel-bg-img"
            use:trackBgImgAspectRatio={theme.effectivePanelBgUrls.right}
            style:display={theme.failedPanelBg.right ? "none" : undefined}
            onerror={() => theme.markPanelBgFailed("right")}
          />
        {/if}
        <div class="chat-panel-bg-scrim"></div>
      </div>
      {#if import.meta.env.DEV && theme.sideDragActive.right}
        <div class="chat-panel-dev-drop-overlay" role="presentation">
          <div class="chat-panel-dev-drop-box">
            <span class="text-xs font-bold text-[var(--skin-accent)]">松开替换为右侧面板壁纸</span>
            <span class="text-[11px] text-[var(--chat-meta-color)]">仅本地开发预览</span>
          </div>
        </div>
      {/if}
      <audio bind:this={music.chatAudio} preload="metadata" playsinline></audio>
      {#if engine.MusicPanelComp}
      {#key room.currentRoom}
      <engine.MusicPanelComp
        bind:this={music.musicPanelRef}
        onClose={session.isMobileLayout ? () => { session.mobileDrawer = "none"; } : undefined}
      />
      {/key}
      {:else}
        <div class="relative z-10 flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-xs text-[var(--chat-meta-color)]">
          <svg class="w-5 h-5 animate-spin text-(--primary)" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
            <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
          </svg>
          <span>正在载入点歌台...</span>
        </div>
      {/if}
    </div>
    {#if session.isInspectorResizing}
      <div class="chat-inspector-drag-shield" aria-hidden="true"></div>
    {/if}
  </div>

  {#if (session.showProfileModal && !engine.ChatProfileModalComp) || (session.showUserDetailModal && !engine.ChatUserDetailModalComp) || (session.showAuthModal && !engine.ChatAuthModalComp) || (session.showPollCreateModal && !engine.ChatPollCreateModalComp) || (session.showRoomInfoModal && !engine.ChatRoomInfoModalComp) || (session.showStatsModal && !engine.ChatStatsModalComp) || (session.inspectorPlacement === "modal" && !engine.ChatThreadModalComp) || (session.sourceModalMessage && !engine.ChatMessageSourceModalComp)}
    <ChatModal
      open={true}
      title={session.showAuthModal ? "登录" : session.showPollCreateModal ? "发起投票" : session.showProfileModal ? "个人中心" : session.showRoomInfoModal ? "房间信息" : session.showStatsModal ? "茶室数据统计" : session.sourceModalMessage && !engine.ChatMessageSourceModalComp ? "查看消息源码" : session.inspectorPlacement === "modal" && !engine.ChatThreadModalComp ? "线程回复" : isLazyAiDetailSeed && session.currentUser?.isAdmin ? "AI 助手" : "成员名片"}
      size={session.showProfileModal || session.showUserDetailModal || session.showStatsModal ? "lg" : session.showRoomInfoModal || session.inspectorPlacement === "modal" ? "md" : "sm"}
      mobile={session.showAuthModal ? "compact" : "full"}
      fillHeightOnDesktop={session.showUserDetailModal || session.showRoomInfoModal || session.showStatsModal || session.inspectorPlacement === "modal"}
      dialogClass={session.showAuthModal ? "chat-auth-sheet" : session.showProfileModal ? "chat-profile-dialog" : session.showUserDetailModal ? (isLazyAiDetailSeed && session.currentUser?.isAdmin ? "chat-user-detail-dialog chat-user-detail-dialog--ai" : "chat-user-detail-dialog") : session.showRoomInfoModal ? "chat-room-info-dialog" : session.showStatsModal ? "chat-stats-dialog" : session.inspectorPlacement === "modal" ? "chat-thread-dialog" : ""}
      topPriority={session.showAuthModal || session.showUserDetailModal}
      onClose={() => {
        session.showAuthModal = false;
        session.showPollCreateModal = false;
        session.showProfileModal = false;
        session.showUserDetailModal = false;
        session.showRoomInfoModal = false;
        session.showStatsModal = false;
        if (session.inspectorPlacement === "modal" && !engine.ChatThreadModalComp) {
          session.closeInspector();
        }
        if (session.sourceModalMessage && !engine.ChatMessageSourceModalComp) {
          session.closeSourceModal();
        }
      }}
    >
      {#if session.showUserDetailModal && !engine.ChatUserDetailModalComp}
        <ChatUserDetailSkeleton section={isLazyAiDetailSeed ? (session.currentUser?.isAdmin ? "admin" : "public") : "member"} />
      {:else}
        <div class="flex-1 min-h-0 flex items-center justify-center gap-2 py-10 text-sm text-[var(--chat-meta-color)]" role="status">
          <svg class="w-5 h-5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" opacity="0.25"/><path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <span>正在加载...</span>
        </div>
      {/if}
    </ChatModal>
  {/if}

  {#snippet versionCover(url: string | undefined)}
    <span class="chat-version-cover" aria-hidden="true">
      <svg class="size-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 17.5V6l11-2v11.5" />
        <ellipse cx="6.5" cy="17.5" rx="2.5" ry="2" />
        <ellipse cx="17.5" cy="15.5" rx="2.5" ry="2" />
      </svg>
      {#if url}
        {#key url}
          <img src={url} alt="" decoding="async" onerror={(event) => { event.currentTarget.hidden = true; }} />
        {/key}
      {/if}
    </span>
  {/snippet}

  {#if music.rotationOfferOpen && music.rotationOrigin}
    <div
      bind:this={music.versionPopover}
      use:placeVersionPopover={music.versionAnchor}
      use:positionChatFloating={{
        reference: music.versionAnchor,
        placement: "top-end",
        gap: 8,
        fitViewport: true,
        onReferenceHidden: () => { music.versionAnchor = undefined; },
      }}
      data-chat-floating={music.versionAnchor?.isConnected ? "" : undefined}
      role="region"
      aria-label="可播版本"
      class="chat-version-popover"
      class:chat-version-popover--unanchored={!music.versionAnchor?.isConnected}
      aria-busy={music.rotationAction?.pending ?? false}
    >
      <div class="chat-version-row chat-version-original">
        {@render versionCover("cover" in music.rotationOrigin && typeof music.rotationOrigin.cover === "string"
          ? music.rotationOrigin.cover
          : music.rotationOrigin.pic)}
        <div class="min-w-0">
          <p class="chat-version-identity" title={music.rotationOrigin.title + " · " + music.rotationOrigin.artist}>
            <strong>{music.rotationOrigin.title}</strong>
            <span>{music.rotationOrigin.artist}</span>
          </p>
          <p class="chat-version-detail">
            <span>原选曲目</span>
            {#if music.rotationOrigin.durationSec}
              <span class="chat-version-duration">{formatClockSeconds(music.rotationOrigin.durationSec)}</span>
            {/if}
          </p>
        </div>
        <button type="button" class="chat-queue-icon-btn chat-version-close-btn shrink-0" aria-label="关闭版本选择" disabled={music.rotationAction?.pending} onclick={() => music.closeRotationOffer()}>
          <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {#if music.rotationAction?.offer}
        <div class="divide-y divide-[var(--chat-divider-color)] border-t border-[var(--chat-divider-color)]">
          {#each music.rotationAction.offer.choices as { track, relation } (track.id)}
            {@const difference = describeVersionDifference(music.rotationOrigin, track, relation)}
            {@const duration = describeVersionDuration(music.rotationOrigin.durationSec, track.durationSec)}
            <div class="chat-version-row">
              {@render versionCover(track.cover)}
              <div class="min-w-0">
                <p class="chat-version-identity" title={track.title + " · " + track.artist}>
                  <strong>{track.title}</strong>
                  <span>{track.artist}</span>
                </p>
                <p class="chat-version-detail">
                  <span title={difference}>{difference}</span>
                  {#if track.provider}
                    <span>{formatPlatformLabel(track.provider)}</span>
                  {/if}
                  {#if duration}
                    <span class="chat-version-duration">{duration}</span>
                  {/if}
                </p>
              </div>
              <button
                type="button"
                data-version-choice
                class="btn-regular chat-version-play text-xs font-semibold text-[var(--chat-accent-text)] disabled:opacity-45"
                aria-label={(music.songOfferOrigin ? "点播 " : "切播 ") + track.title + " · " + track.artist}
                disabled={music.rotationAction.pending}
                onclick={() => engine.submitVersionOffer(track.id)}
              >{music.songOfferOrigin ? "点播" : "切播"}</button>
            </div>
          {/each}
        </div>
      {/if}
      {#if music.rotationAction?.pending || music.rotationAction?.message}
        <p class="m-0 px-3 py-2 text-xs text-[var(--chat-meta-color)]" role="status">
          {music.rotationAction.pending ? "正在处理…" : music.rotationAction.message}
        </p>
      {/if}
      {#if !music.rotationAction?.offer && !music.rotationAction?.pending}
        <div class="px-3 pb-2.5">
          {#if music.rotationAction?.code === "NO_SOURCE"}
            <button type="button" class="btn-regular rounded-lg px-2.5 py-2 text-xs font-semibold text-[var(--chat-accent-text)]" onclick={() => engine.searchForAnotherVersion()}>搜索其他版本</button>
          {:else}
            <button type="button" class="btn-regular rounded-lg px-2.5 py-2 text-xs font-semibold text-[var(--chat-accent-text)]" onclick={() => engine.submitVersionOffer()}>重新查找</button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}

  {#if engine.ChatProfileModalComp}
    <engine.ChatProfileModalComp
      open={session.showProfileModal}
      currentUser={session.currentUser}
      chatServerUrl={config.normalizedChatServer}
      auth={session.currentAuth}
      walineServerUrl={config.walineServerUrl}
      roomId={room.currentRoom}
      desktopNotificationMode={session.desktopNotificationMode}
      desktopNotificationPermission={session.desktopNotificationPermission}
      onChangeDesktopNotificationMode={(mode) => session.setDesktopNotificationMode(config.normalizedChatServer, mode)}
      notificationSaving={session.pushSaving}
      notificationTesting={session.pushTesting}
      notificationTestSeconds={session.pushTestSeconds}
      notificationNeedsMigration={session.pushNeedsMigration}
      onTestNotification={() => session.sendTestPush(config.normalizedChatServer)}
      onSave={(draft) => engine.updateProfile(draft)}
      pendingStatus={session.pendingStatusUpdate?.status}
      statusSyncMessage={session.statusSyncMessage}
      onOpenSelfDetail={() => {
        const me = session.currentUser;
        session.showProfileModal = false;
        if (!me) return;
        engine.openUserProfile({
          userKey: me.userKey,
          authType: me.authType,
          name: me.name,
          avatar: me.avatar,
          url: me.url,
          badge: me.badge,
          badgeType: me.badgeType,
          customBadges: me.customBadges,
          isAdmin: me.isAdmin,
          online: true,
          status: session.pendingStatusUpdate?.status ?? me.status,
          bio: me.bio,
          location: me.location,
          matrixUser: me.matrixUser,
          matrixId: me.matrixId,
          matrixServer: me.matrixServer,
        });
      }}
      onClose={() => (session.showProfileModal = false)}
      onLogout={() => engine.logout()}
    />
  {/if}

  {#if engine.ChatUserDetailModalComp}
    <engine.ChatUserDetailModalComp
      open={session.showUserDetailModal}
      seed={session.userDetailSeed}
      roomId={room.currentRoom}
      chatServerUrl={config.normalizedChatServer}
      currentUser={session.currentUser}
      onlineMembers={room.onlineMembers}
      messages={room.messages}
      musicHistoryLogs={music.musicState?.historyLogs ?? []}
      interconnectSites={engine.effectiveInterconnectSites}
      stickerMap={room.stickerMap}
      walineToken={session.walineToken}
      onToast={(msg, tone) => session.showNotice(msg, tone)}
      onClose={() => (session.showUserDetailModal = false)}
      onMention={(name, userKey) => engine.mentionUser(name, userKey)}
      onEditSelf={() => {
        session.showUserDetailModal = false;
        session.showProfileModal = true;
      }}
      onEnqueueTrack={(track, anchor) => engine.enqueueTrack(track, anchor)}
      onOpenPlaylist={(playlistId, summary) => engine.openPlaylistFromProfile(playlistId, summary)}
      onUpdateMemberBadges={(userKey, badges) => engine.updateMemberBadges(userKey, badges)}
      onJumpToMessage={(msgUid) => {
        session.showUserDetailModal = false;
        session.targetMessageUid = msgUid;
        session.mobileDrawer = "none";
        closeSplitRoom();
      }}
    />
  {/if}

  {#if engine.ChatAuthModalComp}
    <engine.ChatAuthModalComp
      open={session.showAuthModal}
      roomId={room.currentRoom}
      chatServerUrl={config.normalizedChatServer}
      walineServerUrl={config.walineServerUrl}
      onAuthenticated={(auth, user) => engine.authenticated(auth, user)}
      onClose={() => (session.showAuthModal = false)}
    />
  {/if}

  {#if engine.ChatPollCreateModalComp}
    <engine.ChatPollCreateModalComp
      open={session.showPollCreateModal}
      onClose={() => (session.showPollCreateModal = false)}
      onSubmit={(q, a, m) => engine.createPoll(q, a, m)}
    />
  {/if}

  {#if engine.ChatRoomInfoModalComp}
    <engine.ChatRoomInfoModalComp
      open={session.showRoomInfoModal}
      roomId={room.currentRoom}
      roomName={room.activeMeta.name}
      matrixRoomName={room.matrixRoomNames[room.currentRoom] || (room.currentRoom === "interconnect" ? "互联聊天室" : room.activeMeta.name)}
      roomAvatar={room.roomAvatars[room.currentRoom] || room.activeMeta.avatar || (room.currentRoom !== "interconnect" ? config.siteAvatar : "")}
      roomTopic={room.roomTopic}
      roomMeta={room.roomMetaByRoom[room.currentRoom] ?? null}
      isAdmin={Boolean(session.currentUser?.isAdmin)}
      chatServerUrl={config.normalizedChatServer}
      auth={session.currentAuth}
      interconnectSites={engine.effectiveInterconnectSites}
      roomOnlineCount={room.roomOnlineMembers.length}
      externalOnlineCount={room.externalOnlineCount}
      observerCount={room.observers.length}
      interconnectSitesCount={engine.effectiveInterconnectSites.length}
      onClose={() => (session.showRoomInfoModal = false)}
      onOpenStats={() => session.openStatsView(true)}
      onOpenInterconnectSites={() => {
        session.showRoomInfoModal = false;
        session.showInterconnect = true;
      }}
      onSetRoomName={(n) => engine.setRoomName(n)}
      onSetTopic={(t) => engine.setTopic(t)}
      onSetRoomAvatar={(a) => engine.setRoomAvatar(a)}
      onSetRoomJoinRule={(r) => engine.setRoomJoinRule(r)}
      onSetRoomHistoryVisibility={(v) => engine.setRoomHistoryVisibility(v)}
      onSetRoomGuestAccess={(g) => engine.setRoomGuestAccess(g)}
      onSetRoomCanonicalAlias={(c, a) => engine.setRoomCanonicalAlias(c, a)}
      onSetRoomPowerLevels={(p) => engine.setRoomPowerLevels(p)}
      onNotify={(msg, tone) => session.showNotice(msg, tone)}
    />
  {/if}

  {#if engine.ChatStatsModalComp}
    <engine.ChatStatsModalComp
      open={session.showStatsModal}
      initialRoom={room.currentRoom === "chat" ? "chat" : "interconnect"}
      initialRange="all"
      chatServerUrl={config.normalizedChatServer}
      interconnectSites={engine.effectiveInterconnectSites}
      stickerMap={room.stickerMap}
      showBackButton={session.statsOpenedFromRoomInfo}
      onBack={() => {
        session.showStatsModal = false;
        session.statsOpenedFromRoomInfo = false;
      }}
      onChangeLayoutMode={(mode) => session.handleStatsLayoutModeChange(mode)}
      onClose={() => {
        session.showStatsModal = false;
        session.showRoomInfoModal = false;
        session.statsOpenedFromRoomInfo = false;
      }}
      onOpenUserProfile={(seed) => engine.openUserProfile(seed)}
    />
  {/if}

  {#if engine.ChatThreadModalComp}
    <engine.ChatThreadModalComp
      open={session.inspectorPlacement === "modal" && Boolean(session.activeThreadRootUid)}
      roomId={session.activeThreadRoute?.roomId || room.currentRoom}
      rootUid={session.activeThreadRootUid}
      initialRootMessage={session.activeThreadRoute?.initialRoot ?? null}
      targetMessageUid={session.activeThreadRoute?.jumpUid ?? ""}
      onJumpToMessage={(uid) => {
        session.closeInspector();
        session.targetMessageUid = uid;
      }}
      onSwitchToPanel={() => session.setTemporaryThreadDisplayMode("panel")}
      roomMessages={room.messages}
      currentUser={session.currentUser}
      mentionCandidates={engine.mergedMentionCandidates}
      formatMentionLabel={formatCandidateMentionName}
      isInterconnectRoom={room.currentRoom === "interconnect"}
      chatServerUrl={config.normalizedChatServer}
      interconnectSites={engine.effectiveInterconnectSites}
      stickerMap={room.stickerMap}
      stickerPacks={room.stickerPacks}
      userNameMap={engine.userNameMap}
      userProfileMap={engine.userProfileMap}
      readReceipts={room.readReceipts}
      clockOffsetMs={music.clockOffsetMs}
      musicState={music.musicState}
      playlistAuth={session.currentAuth}
      onEnqueueTrack={(track, anchor) => engine.enqueueTrack(track, anchor)}
      onFavoriteChanged={() => music.bumpPlaylistRefresh()}
      onNotify={(msg, tone) => session.showNotice(msg, tone)}
      onMention={(name, userKey) => engine.mentionUser(name, userKey)}
      onClose={() => session.closeInspector()}
      onSendMessage={(c, a, m, r, t) => engine.sendMessage(c, a, m, r, t)}
      onEditMessage={(uid, c, m) => engine.editMessage(uid, c, m)}
      onRecallMessage={(uid) => engine.recallMessage(uid)}
      onDeleteMessage={(uid) => engine.deleteMessage(uid)}
      onReaction={(uid, k) => engine.toggleReaction(uid, k)}
      onVotePoll={(p, a) => engine.votePoll(p, a)}
      onEndPoll={(p) => engine.endPoll(p)}
      onOpenUserProfile={(seed) => engine.openUserProfile(seed)}
      onViewSource={(msg) => session.openSourceModal(msg)}
      onRequireAuth={() => session.openAuthModal()}
    />
  {/if}

  {#if engine.ChatMessageSourceModalComp}
    <engine.ChatMessageSourceModalComp
      open={Boolean(session.sourceModalMessage)}
      message={session.sourceModalMessage}
      roomId={room.currentRoom}
      isInterconnectRoom={room.currentRoom === "interconnect"}
      chatServerUrl={config.normalizedChatServer}
      onClose={() => session.closeSourceModal()}
      onNotify={(msg, tone) => session.showNotice(msg, tone)}
    />
  {/if}

  <div
    use:placeGlobalToast
    class="fixed bottom-[calc(2rem+var(--chat-safe-bottom))] left-1/2 -translate-x-1/2 z-[2147483647] px-4 py-2.5 rounded-xl text-white text-sm font-medium shadow-2xl backdrop-blur-md transition-all duration-300 max-w-[90vw] text-center border pointer-events-none select-none inline-flex items-center gap-2 {session.noticeTone === 'error' ? 'bg-red-600/95 dark:bg-red-600/90 border-red-400/50 shadow-red-950/35' : session.noticeTone === 'warning' ? 'bg-amber-500/95 dark:bg-amber-600/92 border-amber-300/60 shadow-amber-950/35' : session.noticeTone === 'success' ? 'bg-emerald-600/95 dark:bg-emerald-600/90 border-emerald-400/50 shadow-emerald-950/35' : session.noticeTone === 'share' ? 'bg-amber-500/95 dark:bg-amber-500/90 border-amber-300/60 shadow-amber-950/35' : 'bg-black/85 dark:bg-neutral-800/90 border-white/10'} {session.noticeVisible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-2 scale-95'}"
    role="status"
    aria-live="polite"
    aria-hidden={!session.noticeVisible}
  >
    {#if session.noticeTone === "error"}
      <svg class="w-4 h-4 shrink-0 text-red-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
    {:else if session.noticeTone === "warning"}
      <svg class="w-4 h-4 shrink-0 text-amber-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    {:else if session.noticeTone === "success"}
      <svg class="w-4 h-4 shrink-0 text-emerald-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    {:else if session.noticeTone === "share"}
      <svg class="w-4 h-4 shrink-0 text-amber-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
      </svg>
    {/if}
    <span>{session.noticeText}</span>
    {#if session.noticeVisible && session.retryShare}
      <button type="button" class="pointer-events-auto cursor-pointer underline" onclick={session.retryShare}>重试</button>
    {/if}
  </div>
</div>
