<script lang="ts">
import { onDestroy } from "svelte";
import type { ChatRoomMeta } from "@/types/chatConfig";
import ChatAvatar from "./ChatAvatar.svelte";
import {
	clampContextMenuPosition,
	collectContextMenuScrollTargets,
	isCompactMobileViewport,
	mountContextMenuBackdrop,
	portalToChatModalLayer,
	subscribeChatContextMenuOpen,
} from "./chatContextMenu";
import { closeChatActionSheet, fadeChatSheetBackdrop } from "./chatSheetMotion";
import {
	attachSwipeDismiss,
	formatSwipeBackdropAlpha,
} from "./chatSwipeDismiss";
import type { ChatUserDetailSeed } from "./chatTypes";

export type RoomPanelContextMenuState =
	| {
			kind: "member";
			rawX: number;
			rawY: number;
			x: number;
			y: number;
			trigger: "contextmenu" | "longpress";
			displayName: string;
			subtitle: string;
			avatar?: string;
			userKey: string;
			isSelf: boolean;
			profileSeed: ChatUserDetailSeed;
	  }
	| {
			kind: "self";
			rawX: number;
			rawY: number;
			x: number;
			y: number;
			trigger: "contextmenu" | "longpress";
			displayName: string;
			subtitle: string;
			avatar?: string;
			profileSeed: ChatUserDetailSeed;
	  }
	| {
			kind: "room";
			rawX: number;
			rawY: number;
			x: number;
			y: number;
			room: ChatRoomMeta;
			isCurrent: boolean;
	  };

interface Props {
	sourceId: string;
	menu: RoomPanelContextMenuState;
	anchorEl?: HTMLElement | null;
	onClose: () => void;
	onMention?: (name: string, userKey?: string) => void;
	onOpenProfile?: () => void;
	onOpenUserProfile?: (seed: ChatUserDetailSeed) => void;
	onPreviewAvatar?: (avatarUrl: string | undefined, name: string) => void;
	onRoomSelect?: (roomId: string) => void;
	onNotify?: (msg: string, tone?: "default" | "error" | "success") => void;
}

const {
	sourceId,
	menu,
	anchorEl = null,
	onClose,
	onMention,
	onOpenProfile,
	onOpenUserProfile,
	onPreviewAvatar,
	onRoomSelect,
	onNotify,
}: Props = $props();

let menuEl: HTMLDivElement | null = $state(null);
let dialogEl: HTMLDialogElement | null = $state(null);
let pressedBackdrop: HTMLButtonElement | null = null;
let sheetDragY = $state(0);
let sheetBackdropAlpha = $state("");
let posX = $state(menu.x);
let posY = $state(menu.y);

const isMobileSheet = $derived(
	(menu.kind === "member" || menu.kind === "self") && isCompactMobileViewport(),
);

function syncPosition(node: HTMLDivElement) {
	const rect = node.getBoundingClientRect();
	const next = clampContextMenuPosition(
		menu.rawX,
		menu.rawY,
		rect.width || 224,
		rect.height || 180,
	);
	posX = next.x;
	posY = next.y;
}

function mountDesktopMenu(node: HTMLDivElement) {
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
			onClose();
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
	void menu.rawX;
	void menu.rawY;
	posX = menu.x;
	posY = menu.y;
	if (menuEl) syncPosition(menuEl);
});

$effect(() => {
	const unsubOther = subscribeChatContextMenuOpen(sourceId, onClose);
	if (isMobileSheet) {
		return () => {
			unsubOther();
		};
	}

	const scrollTargets = collectContextMenuScrollTargets(anchorEl);
	const onPointerDown = (e: PointerEvent) => {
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
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			onClose();
		}
	};
	const onScroll = (e: Event) => {
		const target = e.target;
		if (target instanceof Node && menuEl?.contains(target)) return;
		if (target && !scrollTargets.has(target)) return;
		onClose();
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
	dialogEl = null;
});
</script>

{#if isMobileSheet && (menu.kind === "member" || menu.kind === "self")}
  <dialog
    use:openMobileSheetDialog
    out:fadeChatSheetBackdrop
    class="chat-mobile-action-sheet-wrap"
    aria-label={menu.kind === "self" ? "个人资料操作" : `成员操作：${menu.displayName}`}
    oncancel={(e) => {
      e.preventDefault();
      onClose();
    }}
  >
    <button
      type="button"
      class="chat-mobile-action-sheet-backdrop"
      style={sheetBackdropAlpha
        ? `opacity: ${sheetBackdropAlpha}; transition: none;`
        : undefined}
      aria-label="关闭操作菜单"
      onpointerdown={(e) => (pressedBackdrop = e.currentTarget)}
      onpointercancel={() => (pressedBackdrop = null)}
      onclick={(e) => {
        if (e.detail === 0 || e.currentTarget === pressedBackdrop) {
          onClose();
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
        <div class="shrink-0">
          <ChatAvatar
            src={menu.avatar}
            name={menu.displayName}
            size="md"
            class="w-10! h-10!"
            ring
          />
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-[14.5px] font-bold text-[var(--skin-text)] truncate leading-snug">
            {menu.displayName}
          </div>
          {#if menu.subtitle}
            <div class="text-[12.5px] text-[var(--chat-meta-color)] truncate mt-0.5 leading-snug">
              {menu.subtitle}
            </div>
          {/if}
        </div>
        <button
          type="button"
          class="chat-drawer-close-btn shrink-0"
          aria-label="关闭菜单"
          onclick={onClose}
        >
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      <div class="chat-mobile-sheet-controls flex flex-col gap-1">
        {#if menu.kind === "self"}
          {#if onOpenProfile}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                onClose();
                onOpenProfile();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
              <span>编辑个人资料</span>
            </button>
          {/if}

          {#if onOpenUserProfile}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                const seed = menu.profileSeed;
                onClose();
                onOpenUserProfile(seed);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>查看个人名片</span>
            </button>
          {/if}

          {#if onOpenProfile || onOpenUserProfile}
            <div class="h-px bg-[var(--chat-divider-color)] my-0.5"></div>
          {/if}
        {:else}
          {#if !menu.isSelf && onMention}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                const name = menu.displayName;
                const key = menu.userKey;
                onClose();
                onMention(name, key);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
              </svg>
              <span>提及 Ta</span>
            </button>
          {/if}

          {#if onOpenUserProfile}
            <button
              type="button"
              class="chat-mobile-sheet-action-btn is-large"
              onclick={() => {
                const seed = menu.profileSeed;
                onClose();
                onOpenUserProfile(seed);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>查看个人资料</span>
            </button>
          {/if}

          {#if (!menu.isSelf && onMention) || onOpenUserProfile}
            <div class="h-px bg-[var(--chat-divider-color)] my-0.5"></div>
          {/if}
        {/if}

        {#if menu.avatar && onPreviewAvatar}
          <button
            type="button"
            class="chat-mobile-sheet-action-btn is-large"
            onclick={() => {
              const av = menu.avatar;
              const name = menu.displayName;
              onClose();
              onPreviewAvatar(av, name);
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

        <button
          type="button"
          class="chat-mobile-sheet-action-btn is-large"
          onclick={() => {
            const name = menu.displayName;
            onClose();
            void copyText(name, "昵称");
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
          </svg>
          <span>复制昵称</span>
        </button>
      </div>
    </div>
  </dialog>
{:else}
  <div
    use:mountDesktopMenu
    data-room-context-menu
    role="menu"
    aria-label={menu.kind === "self"
      ? "个人资料操作"
      : menu.kind === "member"
        ? `成员操作：${menu.displayName}`
        : `房间操作：${menu.room.name}`}
    class="chat-context-menu"
    style="left: {posX}px; top: {posY}px;"
    oncontextmenu={(e) => {
      e.preventDefault();
      e.stopPropagation();
    }}
  >
    {#if menu.kind === "member" || menu.kind === "self"}
      <div class="chat-context-menu-header flex items-center gap-2.5">
        <div class="shrink-0">
          <ChatAvatar
            src={menu.avatar}
            name={menu.displayName}
            size="sm"
            class="w-8! h-8!"
            ring
          />
        </div>
        <div class="min-w-0 flex-1">
          <div class="chat-context-menu-title">{menu.displayName}</div>
          {#if menu.subtitle}
            <div class="chat-context-menu-subtitle">{menu.subtitle}</div>
          {/if}
        </div>
      </div>

      {#if menu.kind === "self"}
        {#if onOpenProfile}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              onClose();
              onOpenProfile();
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            </svg>
            <span>编辑个人资料</span>
          </button>
        {/if}

        {#if onOpenUserProfile}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const seed = menu.profileSeed;
              onClose();
              onOpenUserProfile(seed);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>查看个人名片</span>
          </button>
        {/if}

        {#if onOpenProfile || onOpenUserProfile}
          <div class="chat-context-menu-divider"></div>
        {/if}
      {:else}
        {#if !menu.isSelf && onMention}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const name = menu.displayName;
              const key = menu.userKey;
              onClose();
              onMention(name, key);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
            </svg>
            <span>提及 Ta</span>
          </button>
        {/if}

        {#if onOpenUserProfile}
          <button
            type="button"
            role="menuitem"
            class="chat-context-menu-item"
            onclick={() => {
              const seed = menu.profileSeed;
              onClose();
              onOpenUserProfile(seed);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>查看个人资料</span>
          </button>
        {/if}

        {#if (!menu.isSelf && onMention) || onOpenUserProfile}
          <div class="chat-context-menu-divider"></div>
        {/if}
      {/if}

      {#if menu.avatar && onPreviewAvatar}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const av = menu.avatar;
            const name = menu.displayName;
            onClose();
            onPreviewAvatar(av, name);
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

      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          const name = menu.displayName;
          onClose();
          void copyText(name, "昵称");
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </svg>
        <span>复制昵称</span>
      </button>
    {:else}
      {@const roomLabel = menu.room.id === "assistant" ? menu.room.name : `#${menu.room.name}`}
      <div class="chat-context-menu-header">
        <div class="chat-context-menu-title">{roomLabel}</div>
        {#if menu.room.subtitle}
          <div class="chat-context-menu-subtitle">{menu.room.subtitle}</div>
        {/if}
      </div>

      {#if !menu.isCurrent && onRoomSelect}
        <button
          type="button"
          role="menuitem"
          class="chat-context-menu-item"
          onclick={() => {
            const roomId = menu.room.id;
            onClose();
            onRoomSelect(roomId);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
          <span>切换到此房间</span>
        </button>
      {/if}

      <button
        type="button"
        role="menuitem"
        class="chat-context-menu-item"
        onclick={() => {
          const name = menu.room.name;
          onClose();
          void copyText(name, "房间名称");
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </svg>
        <span>复制房间名称</span>
      </button>
    {/if}
  </div>
{/if}
