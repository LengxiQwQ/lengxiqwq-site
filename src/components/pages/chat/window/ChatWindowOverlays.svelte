<script lang="ts">
import ChatMessage from "../ChatMessage.svelte";
import ChatStickerPicker from "../ChatStickerPicker.svelte";
import { QUICK_REACTION_PRESETS } from "../chatReactions";
import {
	closeChatActionSheet,
	fadeChatSheetBackdrop,
} from "../chatSheetMotion";
import {
	attachSwipeDismiss,
	formatSwipeBackdropAlpha,
} from "../chatSwipeDismiss";
import type { ChatMessageRecord } from "../chatTypes";
import { isEditingChatInput } from "../chatViewport";
import { useChat } from "../stores/chatContext.svelte";
import type { MobileActionTarget } from "./windowHelpers";

interface Props {
	isDraggingFiles: boolean;
	onCenterWallpaperDrop: (e: DragEvent) => void;
	mobileActionTarget: MobileActionTarget | null;
	inThreadView?: boolean;
	onCloseMobileActions: () => void;
	onStartReply: (msg: ChatMessageRecord) => void;
	onStartEdit: (msg: ChatMessageRecord) => void;
	onOpenThread?: (msg: ChatMessageRecord) => void;
	onViewSource: (msg: ChatMessageRecord) => void;
}

const {
	isDraggingFiles,
	onCenterWallpaperDrop,
	mobileActionTarget,
	inThreadView = false,
	onCloseMobileActions,
	onStartReply,
	onStartEdit,
	onOpenThread,
	onViewSource,
}: Props = $props();

const { config, session, room, engine } = useChat();

let mobileActionDialog = $state<HTMLDialogElement | null>(null);
let pressedActionBackdrop: HTMLButtonElement | null = null;
let mobileShowMoreReactions = $state(false);
let previewSelectionReady = $state(false);
let sheetDragY = $state(0);
let sheetBackdropAlpha = $state("");

$effect(() => {
	if (!mobileActionTarget) {
		pressedActionBackdrop = null;
		mobileShowMoreReactions = false;
		previewSelectionReady = false;
		sheetDragY = 0;
		sheetBackdropAlpha = "";
		return;
	}
	previewSelectionReady = false;
	sheetDragY = 0;
	sheetBackdropAlpha = "";
	if (typeof window === "undefined") return;
	try {
		window.getSelection()?.removeAllRanges();
	} catch {}

	let unlockTimer: number | null = null;
	let unlocked = false;
	const scheduleUnlock = (delayMs: number) => {
		if (unlocked) return;
		if (unlockTimer !== null) window.clearTimeout(unlockTimer);
		unlockTimer = window.setTimeout(() => {
			unlocked = true;
			unlockTimer = null;
			previewSelectionReady = true;
		}, delayMs);
	};

	const onPointerRelease = () => {
		scheduleUnlock(80);
	};

	window.addEventListener("pointerup", onPointerRelease, {
		capture: true,
		passive: true,
	});
	window.addEventListener("touchend", onPointerRelease, {
		capture: true,
		passive: true,
	});
	window.addEventListener("pointercancel", onPointerRelease, {
		capture: true,
		passive: true,
	});
	scheduleUnlock(650);

	return () => {
		unlocked = true;
		if (unlockTimer !== null) window.clearTimeout(unlockTimer);
		window.removeEventListener("pointerup", onPointerRelease, true);
		window.removeEventListener("touchend", onPointerRelease, true);
		window.removeEventListener("pointercancel", onPointerRelease, true);
	};
});

function openMobileActionDialog(dialog: HTMLDialogElement) {
	if (isEditingChatInput(document.activeElement)) {
		(document.activeElement as HTMLElement).blur();
	}
	dialog.showModal();
	return {
		destroy() {
			if (dialog.open) dialog.close();
		},
	};
}

function closeMobileActions() {
	pressedActionBackdrop = null;
	mobileShowMoreReactions = false;
	sheetDragY = 0;
	sheetBackdropAlpha = "";
	onCloseMobileActions();
}

function bindActionSheetSwipe(sheetEl: HTMLDivElement) {
	const detach = attachSwipeDismiss(sheetEl, {
		axis: "y",
		direction: 1,
		isActive: () =>
			window.matchMedia("(width < 768px), (pointer: coarse)").matches,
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
			closeMobileActions();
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

function releaseMobileActions() {
	if (mobileActionDialog?.open) mobileActionDialog.close();
	closeMobileActions();
}
</script>

<!-- 视窗全屏拖拽放置提示层 -->
{#if isDraggingFiles}
  <div class="chat-drag-overlay" role="presentation">
    {#if import.meta.env.DEV}
      <div class="chat-drag-dual-wrap">
        <div class="chat-drag-box flex-1">
          <div class="w-11 h-11 rounded-2xl bg-[var(--skin-accent)]/15 text-[var(--skin-accent)] flex items-center justify-center mb-2 animate-bounce">
            <svg class="w-5.5 h-5.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>
          <span class="text-sm font-bold text-[var(--deep-text)]">添加为消息附件</span>
          <span class="text-xs text-[var(--chat-meta-color)] mt-1">拖放到聊天窗口其余区域</span>
        </div>
        <div
          class="chat-drag-box chat-drag-box--wallpaper flex-1"
          role="region"
          aria-label="设为中间聊天区壁纸预览"
          ondragover={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
          }}
          ondrop={(e) => onCenterWallpaperDrop(e)}
        >
          <div class="w-11 h-11 rounded-2xl bg-[var(--primary)]/18 text-[var(--primary)] flex items-center justify-center mb-2">
            <svg class="w-5.5 h-5.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
          </div>
          <span class="text-sm font-bold text-[var(--primary)]">设为聊天区壁纸预览</span>
          <span class="text-xs text-[var(--chat-meta-color)] mt-1">松开图片替换中间背景（本地开发）</span>
        </div>
      </div>
    {:else}
      <div class="chat-drag-box">
        <div class="w-12 h-12 rounded-2xl bg-[var(--skin-accent)]/15 text-[var(--skin-accent)] flex items-center justify-center mb-2 animate-bounce">
          <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
        </div>
        <span class="text-sm font-bold text-[var(--deep-text)]">拖拽文件到此处添加为附件</span>
        <span class="text-xs text-[var(--chat-meta-color)] mt-1">支持照片、音视频、文档或压缩包</span>
      </div>
    {/if}
  </div>
{/if}

<!-- 移动端：点击消息气泡弹出的底部大按钮操作抽屉 -->
{#if mobileActionTarget}
  {@const activeMsg = room.messages.find((m) => m.msgUid === mobileActionTarget?.message.msgUid) ?? mobileActionTarget.message}
  {@const activeIsPrivilegedRecall = Boolean(session.currentUser?.isAdmin && activeMsg.isRedacted)}
  {@const activeIsPinned = room.pinnedUids.includes(activeMsg.msgUid)}
  {@const hasTextContent = Boolean(activeMsg.content?.trim())}
  <dialog
    bind:this={mobileActionDialog}
    use:openMobileActionDialog
    out:fadeChatSheetBackdrop
    class="chat-mobile-action-sheet-wrap"
    aria-label="消息操作菜单"
    oncancel={(e) => {
      e.preventDefault();
      closeMobileActions();
    }}
  >
    <button
      type="button"
      class="chat-mobile-action-sheet-backdrop"
      style={sheetBackdropAlpha
        ? `opacity: ${sheetBackdropAlpha}; transition: none;`
        : undefined}
      aria-label="关闭消息操作菜单"
      onpointerdown={(e) => (pressedActionBackdrop = e.currentTarget)}
      onpointercancel={() => (pressedActionBackdrop = null)}
      onclick={(e) => {
        if (e.detail === 0 || e.currentTarget === pressedActionBackdrop) {
          closeMobileActions();
        }
        pressedActionBackdrop = null;
      }}
    ></button>

    <div
      class="chat-mobile-action-sheet"
      use:bindActionSheetSwipe
      style={sheetDragY > 0
        ? `transform: translate3d(0, ${sheetDragY}px, 0); transition: none;`
        : undefined}
      out:closeChatActionSheet
    >
      <div class="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mb-2.5 shrink-0" aria-hidden="true"></div>

      <div class="flex items-center justify-between gap-2.5 px-1 pb-2 mb-2.5 border-b border-[var(--skin-line)]">
        <span class="text-[13.5px] font-medium text-[var(--chat-meta-color)] truncate">
          {hasTextContent ? "长按气泡可选字复制" : "消息操作"}
        </span>
        <button
          type="button"
          class="chat-drawer-close-btn shrink-0"
          aria-label="关闭菜单"
          onclick={closeMobileActions}
        >
          <svg class="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      <div
        class="chat-mobile-sheet-bubble-preview mb-3 rounded-2xl border border-[var(--chat-divider-color)] bg-black/[0.03] dark:bg-white/[0.04] px-2.5 py-2.5 {previewSelectionReady ? 'is-selectable' : ''}"
      >
        <ChatMessage
          message={activeMsg}
          isSelf={mobileActionTarget.isSelf}
          showTime={true}
          previewOnly={true}
          isAdmin={Boolean(session.currentUser?.isAdmin)}
          isPinned={activeIsPinned}
          currentUserKey={session.currentUser?.userKey ?? ""}
          isInterconnectRoom={room.activeRoom === "interconnect"}
          stickerMap={room.stickerMap}
          chatServerUrl={config.normalizedChatServer}
          interconnectSites={engine.effectiveInterconnectSites}
        />
      </div>

      <div class="chat-mobile-sheet-controls">
      {#if !activeIsPrivilegedRecall}
        <div class="flex items-center justify-between gap-1.5 mb-3 overflow-x-auto no-scrollbar py-0.5">
          {#each QUICK_REACTION_PRESETS as em (em)}
            {@const isMyReaction = Boolean(session.currentUser?.userKey && activeMsg.reactions?.[em]?.includes(session.currentUser.userKey))}
            <button
              type="button"
              class="chat-mobile-sheet-emoji-btn shrink-0 {isMyReaction ? 'is-active' : ''}"
              aria-label={`回应表情 ${em}`}
              onclick={() => {
                const uid = activeMsg.msgUid;
                closeMobileActions();
                engine.toggleReaction(uid, em);
              }}
            >
              <span>{em}</span>
            </button>
          {/each}
          <button
            type="button"
            class="chat-mobile-sheet-emoji-btn chat-mobile-sheet-more-btn shrink-0 {mobileShowMoreReactions ? 'is-active' : ''}"
            aria-label="更多表情回应"
            onclick={() => {
              mobileShowMoreReactions = !mobileShowMoreReactions;
            }}
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>

        {#if mobileShowMoreReactions}
          <div class="chat-mobile-reaction-picker mb-3 flex h-[min(22rem,52dvh)] flex-col overflow-hidden rounded-xl border border-[var(--chat-divider-color)] bg-[var(--card-bg)]">
            <ChatStickerPicker
              variant="reaction"
              stickerPacks={room.stickerPacks}
              chatServerUrl={config.normalizedChatServer}
              onSelect={(em) => {
                const uid = activeMsg.msgUid;
                closeMobileActions();
                engine.toggleReaction(uid, em);
              }}
              onClose={() => {
                mobileShowMoreReactions = false;
              }}
            />
          </div>
        {/if}
      {/if}

      <div class="grid grid-cols-2 gap-2">
        <!-- 1. 回复相关 -->
        {#if !activeIsPrivilegedRecall && activeMsg.kind === "user"}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={() => {
              const target = activeMsg;
              releaseMobileActions();
              onStartReply(target);
            }}
          >
            <svg class="w-4.5 h-4.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 17 4 12 9 7" />
              <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
            </svg>
            <span>回复消息</span>
          </button>
        {/if}

        {#if !inThreadView && onOpenThread && !activeIsPrivilegedRecall && activeMsg.kind === "user"}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={() => {
              const target = activeMsg;
              releaseMobileActions();
              onOpenThread(target);
            }}
          >
            <svg class="w-4.5 h-4.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M8 9h8" />
              <path d="M8 13h5" />
            </svg>
            <span>线程回复</span>
          </button>
        {/if}

        <!-- 2. 编辑与撤回 -->
        {#if !activeIsPrivilegedRecall && mobileActionTarget.canEdit}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={() => {
              const m = activeMsg;
              releaseMobileActions();
              onStartEdit(m);
            }}
          >
            <svg class="w-4.5 h-4.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            </svg>
            <span>编辑消息</span>
          </button>
        {/if}

        {#if !activeIsPrivilegedRecall && mobileActionTarget.canRecall}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-warning"
            onclick={() => {
              const uid = activeMsg.msgUid;
              closeMobileActions();
              engine.recallMessage(uid);
            }}
          >
            <svg class="w-4.5 h-4.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="1 4 1 10 7 10" />
              <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
            </svg>
            <span>撤回消息</span>
          </button>
        {/if}

        <!-- 3. 常用内容与互动 -->
        {#if !activeIsPrivilegedRecall && activeMsg.content && activeMsg.content.trim()}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={async () => {
              const text = activeMsg.content;
              closeMobileActions();
              try {
                await navigator.clipboard.writeText(text);
                session.showNotice("已复制消息内容");
              } catch {
                session.showNotice("复制失败，请手动长按选择复制");
              }
            }}
          >
            <svg class="w-4.5 h-4.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
              <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
            </svg>
            <span>复制文本</span>
          </button>
        {/if}

        {#if !activeIsPrivilegedRecall && !mobileActionTarget.isSelf && activeMsg.name}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={() => {
              const name = activeMsg.name;
              const key = activeMsg.userKey;
              releaseMobileActions();
              engine.mentionUser(name, key);
            }}
          >
            <span class="w-4.5 h-4.5 inline-flex items-center justify-center font-bold text-[15px] text-[var(--skin-accent)] shrink-0">@</span>
            <span>提及 Ta</span>
          </button>
        {/if}

        <!-- 4. 资料与管理 -->
        {#if !activeIsPrivilegedRecall && activeMsg.userKey}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={() => {
              const m = activeMsg;
              releaseMobileActions();
              engine.openUserProfile({
                userKey: m.userKey,
                name: m.name,
                avatar: m.avatar,
                url: m.url,
                site: m.site,
                siteUrl: m.siteUrl,
                badge: m.badge,
                badgeType: m.badgeType,
                customBadges: m.customBadges,
                isAdmin: m.isAdmin,
              });
            }}
          >
            <svg class="w-4.5 h-4.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>查看资料</span>
          </button>
        {/if}

        {#if !activeIsPrivilegedRecall && session.currentUser?.isAdmin}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={() => {
              const uid = activeMsg.msgUid;
              const wasPinned = activeIsPinned;
              closeMobileActions();
              engine.pinMessage(uid, wasPinned);
            }}
          >
            <svg class="w-4.5 h-4.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="12" y1="17" x2="12" y2="22" />
              <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
            </svg>
            <span>{activeIsPinned ? "取消置顶" : "置顶消息"}</span>
          </button>
        {/if}

        <!-- 5. 低频与危险操作 -->
        {#if !activeIsPrivilegedRecall}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn"
            onclick={() => {
              const target = activeMsg;
              releaseMobileActions();
              onViewSource(target);
            }}
          >
            <svg class="w-4.5 h-4.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="16 18 22 12 16 6" />
              <polyline points="8 6 2 12 8 18" />
            </svg>
            <span>查看源码</span>
          </button>
        {/if}

        {#if !activeIsPrivilegedRecall && mobileActionTarget.canDelete}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-danger"
            onclick={() => {
              const uid = activeMsg.msgUid;
              closeMobileActions();
              engine.deleteMessage(uid);
            }}
          >
            <svg class="w-4.5 h-4.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
            </svg>
            <span>删除消息</span>
          </button>
        {/if}
      </div>
      </div>
    </div>
  </dialog>
{/if}
