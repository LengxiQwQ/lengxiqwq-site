<script module lang="ts">
const activeChatModals: HTMLDivElement[] = [];
let backgroundFocus: HTMLElement | null = null;

function topChatModal(): HTMLDivElement | undefined {
	return (
		activeChatModals
			.filter((modal) => modal.classList.contains("chat-modal-backdrop--top"))
			.at(-1) ?? activeChatModals.at(-1)
	);
}

function syncModalStack(): void {
	const top = topChatModal();
	const preserveBehind = Boolean(
		top?.hasAttribute("data-chat-preserve-behind"),
	);
	for (const modal of activeChatModals) {
		const behind = modal !== top;
		modal.inert = behind;
		modal.toggleAttribute("data-chat-modal-behind", behind && !preserveBehind);
	}
	const root = document.documentElement;
	if (top) {
		root.setAttribute("data-chat-modal-open", "true");
	} else {
		root.removeAttribute("data-chat-modal-open");
	}
	for (const id of ["top-row", "chat-page"]) {
		const background = document.getElementById(id);
		if (background) background.inert = Boolean(top);
	}
}
</script>

<script lang="ts">
import type { Snippet } from "svelte";
import { fadeChatSheetBackdrop, slideChatSheetOut } from "./chatSheetMotion";
import {
	attachSwipeDismiss,
	formatSwipeBackdropAlpha,
} from "./chatSwipeDismiss";
import { CHAT_MOBILE_MEDIA_QUERY, isEditingChatInput } from "./chatViewport";

interface Props {
	open: boolean;
	title: string;
	subtitle?: string;
	ariaLabel?: string;
	size?: "sm" | "md" | "lg";
	dialogClass?: string;
	mobile?: "compact" | "expandable" | "full";
	expandOnScroll?: boolean;
	fillHeightOnDesktop?: boolean;
	lockedMinHeight?: number;
	topPriority?: boolean;
	preserveBehind?: boolean;
	showBackButton?: boolean;
	hideBackButton?: boolean;
	onBack?: () => void;
	onClose: () => void;
	headerLeft?: Snippet;
	headerExtra?: Snippet;
	headerActions?: Snippet;
	children: Snippet;
}

const {
	open,
	title,
	subtitle = "",
	ariaLabel = "",
	size = "sm",
	dialogClass = "",
	mobile = "full",
	expandOnScroll = false,
	fillHeightOnDesktop = false,
	lockedMinHeight = 0,
	topPriority = false,
	preserveBehind = false,
	showBackButton = false,
	hideBackButton = false,
	onBack,
	onClose,
	headerLeft,
	headerExtra,
	headerActions,
	children,
}: Props = $props();

let backdropEl: HTMLDivElement | null = $state(null);
let dialogEl: HTMLDivElement | null = $state(null);
let backdropPointerDown = false;
let expanded = $state(false);
let dragOffset = $state(0);
let dragStart: { id: number; y: number } | null = $state(null);
let dismissDragY = $state(0);
let isDismissDragging = $state(false);
let suppressHandleClick = false;

function placeBackdrop(node: HTMLDivElement) {
	const layer = document.getElementById("chat-modal-layer") ?? document.body;
	layer.appendChild(node);
	return {
		destroy() {
			node.remove();
		},
	};
}

$effect(() => {
	// 退场期间弹窗仍挂在 DOM 上，遮罩随 open 状态开始退场；同步收起弹窗内软键盘，避免键盘滞留到动画结束。
	backdropEl?.toggleAttribute("data-chat-modal-closing", !open);
	if (
		!open &&
		dialogEl?.contains(document.activeElement) &&
		isEditingChatInput(document.activeElement)
	) {
		(document.activeElement as HTMLElement).blur();
	}
});

const sheetBackdropAlpha = $derived.by(() => {
	const activeDragY =
		dismissDragY > 0
			? dismissDragY
			: mobile === "expandable" && !expanded && dragOffset > 0
				? dragOffset
				: 0;
	if (activeDragY <= 0) return undefined;
	const cardH = dialogEl?.getBoundingClientRect().height || 520;
	const progress = Math.min(1, activeDragY / Math.max(200, cardH * 0.55));
	return formatSwipeBackdropAlpha(progress);
});

$effect(() => {
	const backdrop = backdropEl;
	const dialog = dialogEl;
	if (!backdrop || !dialog) return;
	const trigger = document.activeElement;
	if (activeChatModals.length === 0) {
		backgroundFocus = trigger instanceof HTMLElement ? trigger : null;
	}
	activeChatModals.push(backdrop);
	syncModalStack();
	expanded = false;
	dragOffset = 0;
	dragStart = null;
	dismissDragY = 0;
	isDismissDragging = false;
	suppressHandleClick = false;
	const focusFrame = requestAnimationFrame(() => {
		if (open && topChatModal() === backdrop && !dialog.contains(document.activeElement)) {
			dialog.focus({ preventScroll: true });
		}
	});
	const handleKeydown = (e: KeyboardEvent) => {
		if (topChatModal() !== backdrop || e.defaultPrevented || e.isComposing) return;
		if (e.key === "Escape") {
			if (document.querySelector(".fancybox__container")) return;
			e.preventDefault();
			if (open) onClose();
			return;
		}
		if (e.key === "Tab") {
			const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
				'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [contenteditable="true"], [tabindex]',
			)).filter((control) => control.tabIndex >= 0 && control.getClientRects().length > 0 && !control.closest("[inert]"));
			const first = controls[0];
			const last = controls.at(-1);
			const active = document.activeElement;
			if (!active || !controls.includes(active as HTMLElement) || active === (e.shiftKey ? first : last)) {
				e.preventDefault();
				(e.shiftKey ? last ?? dialog : first ?? dialog).focus({ preventScroll: true });
			}
		}
	};
	document.addEventListener("keydown", handleKeydown);
	return () => {
		cancelAnimationFrame(focusFrame);
		document.removeEventListener("keydown", handleKeydown);
		const wasTop = topChatModal() === backdrop;
		activeChatModals.splice(activeChatModals.indexOf(backdrop), 1);
		syncModalStack();
		if (!wasTop) return;
		const nextModal = topChatModal();
		const focusTarget = nextModal ? trigger : backgroundFocus;
		if (!nextModal) backgroundFocus = null;
		requestAnimationFrame(() => {
			const active = document.activeElement;
			if (topChatModal() !== nextModal || (active !== document.body && !backdrop.contains(active))) return;
			if (focusTarget instanceof HTMLElement && focusTarget.isConnected && (!nextModal || nextModal.contains(focusTarget))) {
				focusTarget.focus({ preventScroll: true });
			} else {
				nextModal?.querySelector<HTMLElement>(".chat-dialog-card")?.focus({ preventScroll: true });
			}
		});
	};
});

$effect(() => {
	const dialog = dialogEl;
	if (!open || !dialog) return;

	let kbSwipeTracking = false;
	let kbSwipeStartX = 0;
	let kbSwipeStartY = 0;

	const canPullDownToDismissKeyboard = (target: EventTarget | null): boolean => {
		if (!(target instanceof Element)) return false;
		if (
			target.closest(
				'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-no-sheet-drag], .chat-slim-slider, .chat-slider-control',
			)
		) {
			return false;
		}
		let node: HTMLElement | null =
			target instanceof HTMLElement ? target : target.parentElement;
		while (node && node !== dialog) {
			const overflowY = getComputedStyle(node).overflowY;
			if (
				(overflowY === "auto" || overflowY === "scroll") &&
				node.scrollHeight > node.clientHeight + 1 &&
				node.scrollTop > 1
			) {
				return false;
			}
			node = node.parentElement;
		}
		return true;
	};

	const onKeyboardTouchStart = (e: TouchEvent) => {
		if (
			e.touches.length !== 1 ||
			!document.documentElement.hasAttribute("data-chat-keyboard-open") ||
			topChatModal() !== backdropEl ||
			!window.matchMedia(CHAT_MOBILE_MEDIA_QUERY).matches ||
			!canPullDownToDismissKeyboard(e.target)
		) {
			kbSwipeTracking = false;
			return;
		}
		kbSwipeTracking = true;
		kbSwipeStartX = e.touches[0].clientX;
		kbSwipeStartY = e.touches[0].clientY;
	};

	const onKeyboardTouchMove = (e: TouchEvent) => {
		if (!kbSwipeTracking || e.touches.length !== 1) return;
		const dx = e.touches[0].clientX - kbSwipeStartX;
		const dy = e.touches[0].clientY - kbSwipeStartY;
		if (dy > 36 && dy > Math.abs(dx) * 1.2) {
			kbSwipeTracking = false;
			if (
				dialog.contains(document.activeElement) &&
				isEditingChatInput(document.activeElement)
			) {
				(document.activeElement as HTMLElement).blur();
			}
		}
	};

	const onKeyboardTouchEnd = () => {
		kbSwipeTracking = false;
	};

	dialog.addEventListener("touchstart", onKeyboardTouchStart, { passive: true });
	dialog.addEventListener("touchmove", onKeyboardTouchMove, { passive: true });
	dialog.addEventListener("touchend", onKeyboardTouchEnd, { passive: true });
	dialog.addEventListener("touchcancel", onKeyboardTouchEnd, { passive: true });

	const detachSwipe = attachSwipeDismiss(dialog, {
		axis: "y",
		direction: 1,
		isActive: () =>
			window.matchMedia(CHAT_MOBILE_MEDIA_QUERY).matches &&
			topChatModal() === backdropEl &&
			!document.querySelector(".fancybox__container"),
		canStart: (target) => {
			if (document.documentElement.hasAttribute("data-chat-keyboard-open")) {
				return false;
			}
			const el = target instanceof Element ? target : null;
			return !(el?.closest(".chat-dialog-header") && el.closest("button, a[href]"));
		},
		checkScrollBoundary: true,
		onDrag: (offsetPx) => {
			isDismissDragging = true;
			dismissDragY = offsetPx;
		},
		onDismiss: () => {
			isDismissDragging = false;
			onClose();
		},
		onCancel: () => {
			isDismissDragging = false;
			dismissDragY = 0;
		},
	});

	return () => {
		detachSwipe();
		dialog.removeEventListener("touchstart", onKeyboardTouchStart);
		dialog.removeEventListener("touchmove", onKeyboardTouchMove);
		dialog.removeEventListener("touchend", onKeyboardTouchEnd);
		dialog.removeEventListener("touchcancel", onKeyboardTouchEnd);
	};
});

function startDrag(event: PointerEvent) {
	if (!event.isPrimary || event.button !== 0) return;
	suppressHandleClick = false;
	dragStart = { id: event.pointerId, y: event.clientY };
	(event.currentTarget as HTMLButtonElement).setPointerCapture(event.pointerId);
}

function moveDrag(event: PointerEvent) {
	if (dragStart?.id !== event.pointerId) return;
	const delta = event.clientY - dragStart.y;
	if (Math.abs(delta) > 8) suppressHandleClick = true;
	dragOffset = delta;
}

function finishDrag(event: PointerEvent, cancelled = false) {
	if (dragStart?.id !== event.pointerId) return;
	const delta = event.clientY - dragStart.y;
	dragStart = null;
	dragOffset = 0;
	if (cancelled || Math.abs(delta) <= 8) return;
	suppressHandleClick = true;
	if (delta < -56) expanded = true;
	if (
		delta > 48 &&
		document.documentElement.hasAttribute("data-chat-keyboard-open") &&
		dialogEl?.contains(document.activeElement) &&
		isEditingChatInput(document.activeElement)
	) {
		(document.activeElement as HTMLElement).blur();
		return;
	}
	if (delta > 80) {
		if (expanded) expanded = false;
		else onClose();
	}
}

function handlePointerDown(e: PointerEvent) {
	backdropPointerDown = e.target === backdropEl;
}

function handleBackdropClick(e: MouseEvent) {
	if (backdropPointerDown && e.target === backdropEl) {
		onClose();
	}
	backdropPointerDown = false;
}

function handleContentScrollCapture(e: Event) {
	if (!expandOnScroll || mobile !== "expandable" || expanded) return;
	if (!window.matchMedia(CHAT_MOBILE_MEDIA_QUERY).matches) return;
	const target = e.target;
	if (!(target instanceof HTMLElement)) return;
	if (target.scrollTop > 4 && target.scrollHeight > target.clientHeight + 2) {
		expanded = true;
	}
}

const sizeClass = $derived(
	size === "lg"
		? "chat-dialog-card--lg"
		: size === "md"
			? "chat-dialog-card--md"
			: "chat-dialog-card--sm",
);
</script>

{#if open}
  <div
    bind:this={backdropEl}
    use:placeBackdrop
    out:fadeChatSheetBackdrop
    class="chat-modal-backdrop {topPriority ? 'chat-modal-backdrop--top' : ''}"
    style:--chat-sheet-backdrop-alpha={sheetBackdropAlpha}
    data-chat-preserve-behind={preserveBehind ? "true" : undefined}
    role="presentation"
    onpointerdown={handlePointerDown}
    onclick={handleBackdropClick}
  >
    <div
      bind:this={dialogEl}
      out:slideChatSheetOut
      class="chat-dialog-card {sizeClass} {fillHeightOnDesktop ? 'chat-dialog-card--fill-md' : ''} {dialogClass}"
      data-chat-sheet={mobile}
      class:chat-sheet-expanded={expanded}
      class:chat-sheet-dragging={Boolean(dragStart) || isDismissDragging}
      class:chat-sheet-dismissing={dismissDragY > 0}
      style:--chat-dialog-min-height={lockedMinHeight > 0 ? `min(${lockedMinHeight}px, 100%)` : undefined}
      style:--chat-sheet-drag={dragOffset ? `${dragOffset}px` : undefined}
      style:--chat-sheet-dismiss={dismissDragY > 0 ? `${dismissDragY}px` : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || title}
      tabindex="-1"
      onscrollcapture={handleContentScrollCapture}
    >
      {#if mobile === "expandable"}
        <button
          type="button"
          class="chat-sheet-handle"
          aria-label={expanded ? "收起面板" : "展开面板"}
          aria-expanded={expanded}
          onpointerdown={startDrag}
          onpointermove={moveDrag}
          onpointerup={finishDrag}
          onpointercancel={(event) => finishDrag(event, true)}
          onlostpointercapture={(event) => finishDrag(event, true)}
          onclick={(event) => {
            if (event.detail === 0 || !suppressHandleClick) expanded = !expanded;
            suppressHandleClick = false;
          }}
        ><span aria-hidden="true"></span></button>
      {/if}
      <header class="chat-dialog-header shrink-0 flex items-center justify-between gap-2.5 px-3.5 py-3 border-b border-(--chat-divider-color)">
        <div class="flex items-center gap-2 min-w-0 flex-1">
          {#if !hideBackButton && showBackButton}
            <button
              type="button"
              class="chat-tool-btn chat-dialog-back shrink-0"
              aria-label="返回上一级"
              onclick={onBack ?? onClose}
            >
              <svg
                class="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
          {/if}
          {#if headerLeft}
            {@render headerLeft()}
          {/if}
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 min-w-0">
              <h3 class="text-base sm:text-sm font-bold text-[var(--deep-text)] m-0 truncate">
                {title}
              </h3>
              {#if headerExtra}
                {@render headerExtra()}
              {/if}
            </div>
            {#if subtitle}
              <p class="text-xs sm:text-[11px] text-[var(--chat-meta-color)] mt-0.5 mb-0 truncate">
                {subtitle}
              </p>
            {/if}
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          {#if headerActions}
            {@render headerActions()}
          {/if}
          <button
            type="button"
            class="chat-tool-btn chat-dialog-close shrink-0"
            aria-label="关闭弹窗"
            onclick={onClose}
          >
            <svg
              class="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </header>

      <div class="chat-dialog-content flex-1 min-h-0 flex flex-col overflow-hidden">
        {@render children()}
      </div>
    </div>
  </div>
{/if}
