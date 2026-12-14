<script lang="ts">
import { slide } from "svelte/transition";
import ChatTooltip from "../ChatTooltip.svelte";
import { useChat } from "../stores/chatContext.svelte";

const { room, session } = useChat();

let activePinIndex = $state(0);
let lastRoomId = "";

const isPinnedSidebarOpen = $derived(Boolean(session.activePinnedRoute));
const unreadPinnedMessages = $derived(room.unreadPinnedMessages);

const currentPinnedMsg = $derived.by(() => {
	if (unreadPinnedMessages.length === 0) return null;
	const safeIndex = activePinIndex % unreadPinnedMessages.length;
	return unreadPinnedMessages[safeIndex] ?? unreadPinnedMessages[0];
});

$effect(() => {
	const currentRoomId = room.currentRoom;
	if (lastRoomId !== currentRoomId) {
		lastRoomId = currentRoomId;
		activePinIndex = 0;
	}
});

$effect(() => {
	if (unreadPinnedMessages.length === 0) {
		activePinIndex = 0;
	} else if (activePinIndex >= unreadPinnedMessages.length) {
		activePinIndex = 0;
	}
});

function getSlideDuration(): number {
	if (
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return 0;
	}
	return 170;
}

function handleOpenCurrentPinned(): void {
	const target = currentPinnedMsg;
	if (!target) return;
	const targetUid = target.msgUid;
	const targetRoom = room.currentRoom;
	room.markPinnedRead();
	session.openPinnedInspector(targetRoom, targetUid);
}

function handleDismissCurrentPinned(): void {
	const target = currentPinnedMsg;
	if (!target) return;
	room.markPinnedRead([target.msgUid]);
}
</script>

{#if currentPinnedMsg}
  <div
    class="chat-pinned-banner"
    transition:slide={{ duration: getSlideDuration() }}
  >
    <button
      type="button"
      class="flex items-center gap-1.5 md:gap-2 truncate flex-1 chat-pinned-btn text-left bg-transparent border-none p-0 text-[var(--skin-text)] cursor-pointer min-w-0"
      aria-label="查看新置顶消息并收起到右上角"
      aria-pressed={isPinnedSidebarOpen}
      onclick={handleOpenCurrentPinned}
    >
      <svg class="w-3.5 h-3.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <line x1="12" y1="17" x2="12" y2="22" />
        <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
      </svg>
      <span class="font-semibold text-xs shrink-0">{currentPinnedMsg.name}:</span>
      <span class="truncate text-xs text-[var(--chat-meta-color)]">
        {currentPinnedMsg.content || (currentPinnedMsg.attachments?.length > 0 ? "[多媒体附件]" : "消息")}
      </span>
    </button>
    <div class="flex items-center gap-1 md:gap-1.5 shrink-0 ml-1.5 md:ml-2">
      {#if unreadPinnedMessages.length > 1}
        <span class="text-[11px] md:text-xs text-[var(--chat-meta-color)] tabular-nums px-0.5 select-none">
          {(activePinIndex % unreadPinnedMessages.length) + 1}/{unreadPinnedMessages.length}
        </span>
        <ChatTooltip text="查看下一条新置顶">
          <button
            type="button"
            class="chat-pinned-action-btn"
            aria-label="查看下一条新置顶"
            onclick={() => (activePinIndex = (activePinIndex + 1) % unreadPinnedMessages.length)}
          >
            <svg class="chat-pinned-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        </ChatTooltip>
      {/if}
      <ChatTooltip text="已读，收进右上角">
        <button
          type="button"
          class="chat-pinned-action-btn is-read"
          aria-label="已读并收起到右上角"
          onclick={handleDismissCurrentPinned}
        >
          <svg class="chat-pinned-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </button>
      </ChatTooltip>
    </div>
  </div>
{/if}
