<script lang="ts">
import { onDestroy } from "svelte";
import ChatAvatar from "./ChatAvatar.svelte";
import ChatStickerPicker from "./ChatStickerPicker.svelte";
import {
	clampContextMenuPosition,
	collectContextMenuScrollTargets,
	mountContextMenuBackdrop,
	portalToChatModalLayer,
	subscribeChatContextMenuOpen,
} from "./chatContextMenu";
import {
	resolveMusicExternalHref,
	toChatMusicTrack,
} from "./chatPrivateMusic.svelte";
import {
	QUICK_REACTION_PRESETS,
	type ReactionDisplayInfo,
} from "./chatReactions";
import type { ChatMusicShareData, ChatShareData } from "./chatShareProtocol";
import type { ChatMessageRecord } from "./chatTypes";
import type { ChatMusicTrack } from "./musicTypes";
import type { StickerPack } from "./stickerLoader";

export type ChatMessageContextMenuState =
	| {
			kind: "message";
			rawX: number;
			rawY: number;
			x: number;
			y: number;
			selectedText: string;
			linkHref: string;
	  }
	| {
			kind: "avatar";
			rawX: number;
			rawY: number;
			x: number;
			y: number;
	  }
	| {
			kind: "reaction";
			rawX: number;
			rawY: number;
			x: number;
			y: number;
			emoji: string;
			count: number;
			isMine: boolean;
			display: ReactionDisplayInfo;
	  };

interface Props {
	sourceId: string;
	menu: ChatMessageContextMenuState;
	anchorEl?: HTMLElement | null;
	message: ChatMessageRecord;
	isSelf: boolean;
	isAdmin: boolean;
	isPinned: boolean;
	inThreadView: boolean;
	currentUserKey: string;
	senderName: string;
	canEdit: boolean;
	canRecall: boolean;
	canDelete: boolean;
	hasActivityDetails: boolean;
	mediaRetryCount: number;
	shareData: ChatShareData | null;
	isSharedMusicCurrent: boolean;
	isSharedMusicQueued: boolean;
	stickerPacks: StickerPack[];
	chatServerUrl?: string;
	onClose: () => void;
	onReaction?: (msgUid: string, key: string) => void;
	onReply?: (message: ChatMessageRecord) => void;
	onOpenThread?: (message: ChatMessageRecord) => void;
	onMention?: (name: string, userKey?: string) => void;
	onOpenUserProfile?: () => void;
	onPreviewAvatar?: () => void;
	onLocateMain?: (msgUid: string) => void;
	onOpenActivity: (initialTab?: string) => void;
	onRetryMedia: () => void;
	onEnqueueTrack?: (track: ChatMusicTrack) => void;
	onPin?: (msgUid: string, unpin?: boolean) => void;
	onEdit?: (message: ChatMessageRecord) => void;
	onRecall?: (msgUid: string) => void;
	onViewSource?: (message: ChatMessageRecord) => void;
	onDelete?: (msgUid: string) => void;
	onNotify?: (msg: string, tone?: "default" | "error" | "success") => void;
}

const {
	sourceId,
	menu,
	anchorEl = null,
	message,
	isSelf,
	isAdmin,
	isPinned,
	inThreadView,
	currentUserKey,
	senderName,
	canEdit,
	canRecall,
	canDelete,
	hasActivityDetails,
	mediaRetryCount,
	shareData,
	isSharedMusicCurrent,
	isSharedMusicQueued,
	stickerPacks,
	chatServerUrl,
	onClose,
	onReaction,
	onReply,
	onOpenThread,
	onMention,
	onOpenUserProfile,
	onPreviewAvatar,
	onLocateMain,
	onOpenActivity,
	onRetryMedia,
	onEnqueueTrack,
	onPin,
	onEdit,
	onRecall,
	onViewSource,
	onDelete,
	onNotify,
}: Props = $props();

let menuEl: HTMLDivElement | null = $state(null);
let standalonePickerPos = $state<{ rawX: number; rawY: number } | null>(null);
let posX = $state(menu.x);
let posY = $state(menu.y);

const musicShare = $derived<ChatMusicShareData | null>(
	shareData?.kind === "music" ? shareData : null,
);
const musicExternalHref = $derived(
	musicShare ? resolveMusicExternalHref(musicShare) : "",
);

const hasInteractiveGroup = $derived(
	Boolean(
		onReply ||
			(!inThreadView && onOpenThread && message.kind === "user") ||
			(!isSelf && onMention && senderName) ||
			(onOpenUserProfile && message.userKey) ||
			onLocateMain,
	),
);

const hasContentGroup = $derived(
	Boolean(
		(menu.kind === "message" && menu.linkHref) ||
			message.content?.trim() ||
			hasActivityDetails ||
			mediaRetryCount > 0 ||
			musicShare ||
			onViewSource,
	),
);

const hasManageGroup = $derived(
	Boolean(
		(isAdmin && onPin) || (canEdit && onEdit && !message.replyTo?.isRecalled),
	),
);

const hasDangerGroup = $derived(
	Boolean((canRecall && onRecall) || (canDelete && onDelete)),
);

function syncPosition(node: HTMLDivElement) {
	const rect = node.getBoundingClientRect();
	const rawX = standalonePickerPos ? standalonePickerPos.rawX : menu.rawX;
	const rawY = standalonePickerPos ? standalonePickerPos.rawY : menu.rawY;
	const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
	const vh = typeof window !== "undefined" ? window.innerHeight : 800;
	const fallbackW = standalonePickerPos
		? Math.min(576, Math.max(240, vw - 24))
		: 224;
	const fallbackH = standalonePickerPos
		? Math.min(352, Math.round(vh * 0.52))
		: 240;
	const next = clampContextMenuPosition(
		rawX,
		rawY,
		rect.width || fallbackW,
		rect.height || fallbackH,
	);
	posX = next.x;
	posY = next.y;
}

function mountContextMenu(node: HTMLDivElement) {
	menuEl = node;
	const cleanupBackdrop = mountContextMenuBackdrop(onClose);
	const cleanupPortal = portalToChatModalLayer(node);
	syncPosition(node);
	let ro: ResizeObserver | null = null;
	if (typeof ResizeObserver !== "undefined") {
		ro = new ResizeObserver(() => {
			syncPosition(node);
		});
		ro.observe(node);
	}
	return {
		update() {
			syncPosition(node);
		},
		destroy() {
			ro?.disconnect();
			cleanupPortal();
			cleanupBackdrop();
			if (menuEl === node) menuEl = null;
		},
	};
}

$effect(() => {
	void menu.rawX;
	void menu.rawY;
	void standalonePickerPos;
	if (menuEl) syncPosition(menuEl);
});

$effect(() => {
	const scrollTargets = collectContextMenuScrollTargets(anchorEl);
	const handlePointerDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement | null;
		if (
			target &&
			(menuEl?.contains(target) ||
				target.hasAttribute?.("data-chat-context-backdrop"))
		) {
			return;
		}
		onClose();
	};
	const handleKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			onClose();
		}
	};
	const handleScroll = (e: Event) => {
		const target = e.target;
		if (target instanceof Node && menuEl?.contains(target)) return;
		if (target && !scrollTargets.has(target)) return;
		onClose();
	};
	const unsubOther = subscribeChatContextMenuOpen(sourceId, onClose);
	window.addEventListener("pointerdown", handlePointerDown, true);
	window.addEventListener("keydown", handleKeyDown, true);
	window.addEventListener("scroll", handleScroll, true);
	return () => {
		unsubOther();
		window.removeEventListener("pointerdown", handlePointerDown, true);
		window.removeEventListener("keydown", handleKeyDown, true);
		window.removeEventListener("scroll", handleScroll, true);
	};
});

async function copyText(text: string, label: string) {
	if (!text) return;
	try {
		await navigator.clipboard.writeText(text);
		onNotify?.(`已复制${label}`, "default");
	} catch {
		onNotify?.("复制失败，请手动复制", "error");
	}
}

onDestroy(() => {
	menuEl = null;
});
</script>

{#if standalonePickerPos && onReaction}
  <div
    use:mountContextMenu
    data-chat-context-menu
    role="dialog"
    aria-label="选择回应表情"
    class="chat-context-reaction-picker-wrap"
    style="left: {posX}px; top: {posY}px;"
    oncontextmenu={(e) => {
      e.preventDefault();
      e.stopPropagation();
    }}
  >
    <div class="chat-emoji-popover chat-sticker-popover chat-reaction-system-picker w-full h-full">
      <ChatStickerPicker
        stickerPacks={stickerPacks}
        chatServerUrl={chatServerUrl}
        variant="reaction"
        open={true}
        onSelect={(emoji) => {
          onClose();
          onReaction(message.msgUid, emoji);
        }}
        onClose={onClose}
      />
    </div>
  </div>
{:else}
<div
  use:mountContextMenu
  data-chat-context-menu
  role="menu"
  aria-label={menu.kind === "avatar"
    ? `成员操作：${senderName}`
    : menu.kind === "reaction"
      ? `回应操作：${menu.display.alt}`
      : "消息操作菜单"}
  class="chat-context-menu {menu.kind === 'message' ? 'chat-context-menu--wide' : ''}"
  style="left: {posX}px; top: {posY}px;"
  oncontextmenu={(e) => {
    e.preventDefault();
    e.stopPropagation();
  }}
>
  {#if menu.kind === "avatar"}
    <div class="chat-context-menu-header flex items-center gap-2.5">
      <div class="shrink-0">
        <ChatAvatar
          src={message.avatar}
          name={senderName || "成员"}
          size="sm"
          class="w-8! h-8!"
          ring
        />
      </div>
      <div class="min-w-0 flex-1">
        <div class="chat-context-menu-title">{senderName || "成员"}</div>
      </div>
    </div>

    {#if !isSelf && onMention && senderName}
      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          onClose();
          onMention(senderName, message.userKey);
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
        </svg>
        <span>提及 Ta</span>
      </button>
    {/if}

    {#if onOpenUserProfile && message.userKey}
      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          onClose();
          onOpenUserProfile();
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
        <span>查看个人资料</span>
      </button>
    {/if}

    {#if ((!isSelf && onMention && senderName) || (onOpenUserProfile && message.userKey)) && (onPreviewAvatar || senderName)}
      <div class="chat-context-menu-divider"></div>
    {/if}

    {#if onPreviewAvatar}
      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          onClose();
          onPreviewAvatar();
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
          <line x1="11" y1="8" x2="11" y2="14" />
          <line x1="8" y1="11" x2="14" y2="11" />
        </svg>
        <span>查看大图头像</span>
      </button>
    {/if}

    {#if senderName}
      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          onClose();
          void copyText(senderName, "昵称");
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </svg>
        <span>复制昵称</span>
      </button>
    {/if}
  {:else if menu.kind === "reaction"}
    <div class="chat-context-menu-header flex items-center gap-2">
      {#if menu.display.type === "image" && menu.display.url}
        <img
          src={menu.display.url}
          alt={menu.display.alt}
          class="w-5 h-5 object-contain shrink-0 rounded-xs"
        />
      {:else}
        <span class="text-base leading-none shrink-0">{menu.display.text}</span>
      {/if}
      <div class="min-w-0 flex-1">
        <div class="chat-context-menu-title">{menu.display.alt}</div>
        <div class="chat-context-menu-subtitle">{menu.count} 人回应</div>
      </div>
    </div>

    {#if onReaction}
      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          const emoji = menu.emoji;
          onClose();
          onReaction(message.msgUid, emoji);
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          {#if menu.isMine}
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          {:else}
            <path d="M12 5v14M5 12h14" />
          {/if}
        </svg>
        <span>{menu.isMine ? "取消此回应" : "回应此表情"}</span>
      </button>
    {/if}

    <button
      type="button"
      role="menuitem"
      class="chat-context-menu-item"
      onclick={() => {
        const emoji = menu.emoji;
        onClose();
        onOpenActivity(emoji);
      }}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
      <span>查看回应成员</span>
    </button>
  {:else}
    {#if onReaction}
      <div class="chat-context-menu-reactions" role="group" aria-label="快捷表情回应">
        {#each QUICK_REACTION_PRESETS as em (em)}
          {@const isMine = Boolean(currentUserKey && message.reactions?.[em]?.includes(currentUserKey))}
          <button
            type="button"
            class="chat-context-menu-reaction-btn {isMine ? 'is-active' : ''}"
            aria-label={`回应 ${em}`}
            aria-pressed={isMine}
            onclick={() => {
              onClose();
              onReaction(message.msgUid, em);
            }}
          >
            {em}
          </button>
        {/each}
        <button
          type="button"
          class="chat-context-menu-reaction-btn"
          aria-label="更多表情回应"
          onclick={(e) => {
            standalonePickerPos = {
              rawX: e.clientX || menu.rawX,
              rawY: e.clientY || menu.rawY,
            };
          }}
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>

      {#if menu.selectedText || hasInteractiveGroup || hasContentGroup || hasManageGroup || hasDangerGroup}
        <div class="chat-context-menu-divider"></div>
      {/if}
    {/if}

    {#if menu.selectedText}
      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          const text = menu.selectedText;
          onClose();
          void copyText(text, "选中文字");
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </svg>
        <span>复制选中文字</span>
      </button>
      {#if hasInteractiveGroup || hasContentGroup || hasManageGroup || hasDangerGroup}
        <div class="chat-context-menu-divider"></div>
      {/if}
    {/if}

    {#if hasInteractiveGroup}
      {#if onReply}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onReply(message);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="9 17 4 12 9 7" />
            <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
          </svg>
          <span>回复消息</span>
        </button>
      {/if}

      {#if !inThreadView && onOpenThread && message.kind === "user"}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onOpenThread(message);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <path d="M8 9h8" />
            <path d="M8 13h5" />
          </svg>
          <span>线程回复</span>
        </button>
      {/if}

      {#if !isSelf && onMention && senderName}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onMention(senderName, message.userKey);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
          </svg>
          <span>提及 Ta</span>
        </button>
      {/if}

      {#if onOpenUserProfile && message.userKey}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onOpenUserProfile();
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
          <span>查看资料</span>
        </button>
      {/if}

      {#if onLocateMain}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onLocateMain(message.msgUid);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M12 2v3" />
            <path d="M12 19v3" />
            <path d="M2 12h3" />
            <path d="M19 12h3" />
          </svg>
          <span>定位原消息</span>
        </button>
      {/if}

      {#if hasContentGroup || hasManageGroup || hasDangerGroup}
        <div class="chat-context-menu-divider"></div>
      {/if}
    {/if}

    {#if hasContentGroup}
      {#if menu.linkHref}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const href = menu.linkHref;
            onClose();
            void copyText(href, "链接");
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
          <span>复制链接</span>
        </button>
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const href = menu.linkHref;
            onClose();
            window.open(href, "_blank", "noopener,noreferrer");
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M15 3h6v6" />
            <path d="M10 14 21 3" />
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          </svg>
          <span>新标签打开链接</span>
        </button>
      {/if}

      {#if message.content?.trim()}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const content = message.content;
            onClose();
            void copyText(content, "消息内容");
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
          </svg>
          <span>复制内容</span>
        </button>
      {/if}

      {#if hasActivityDetails}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onOpenActivity();
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          <span>查看已读/回应详情</span>
        </button>
      {/if}

      {#if mediaRetryCount > 0}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onRetryMedia();
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
          <span>重新加载附件</span>
        </button>
      {/if}

      {#if musicShare}
        {#if !isSharedMusicCurrent && !isSharedMusicQueued && onEnqueueTrack}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const track = toChatMusicTrack(musicShare);
              onClose();
              void onEnqueueTrack(track);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>点歌加入队列</span>
          </button>
        {/if}

        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const info = `${musicShare.title} - ${musicShare.artist || "未知歌手"}`;
            onClose();
            void copyText(info, "歌名与歌手");
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
          <span>复制歌名与歌手</span>
        </button>

        {#if musicExternalHref}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const href = musicExternalHref;
              onClose();
              window.open(href, "_blank", "noopener,noreferrer");
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M15 3h6v6" />
              <path d="M10 14 21 3" />
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
            <span>前往原曲链接</span>
          </button>
        {/if}
      {/if}

      {#if onViewSource}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onViewSource(message);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="16 18 22 12 16 6" />
            <polyline points="8 6 2 12 8 18" />
          </svg>
          <span>查看源码</span>
        </button>
      {/if}

      {#if hasManageGroup || hasDangerGroup}
        <div class="chat-context-menu-divider"></div>
      {/if}
    {/if}

    {#if hasManageGroup}
      {#if isAdmin && onPin}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onPin(message.msgUid, isPinned);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="12" y1="17" x2="12" y2="22" />
            <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
          </svg>
          <span>{isPinned ? "取消置顶" : "置顶消息"}</span>
        </button>
      {/if}

      {#if canEdit && onEdit && !message.replyTo?.isRecalled}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            onClose();
            onEdit(message);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
          </svg>
          <span>编辑消息</span>
        </button>
      {/if}

      {#if hasDangerGroup}
        <div class="chat-context-menu-divider"></div>
      {/if}
    {/if}

    {#if hasDangerGroup}
      {#if canRecall && onRecall}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item is-danger"
          onclick={() => {
            onClose();
            onRecall(message.msgUid);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
          </svg>
          <span>撤回消息</span>
        </button>
      {/if}

      {#if canDelete && onDelete}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item is-danger"
          onclick={() => {
            onClose();
            onDelete(message.msgUid);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6h18" />
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
          </svg>
          <span>删除消息</span>
        </button>
      {/if}
    {/if}
  {/if}
</div>
{/if}
