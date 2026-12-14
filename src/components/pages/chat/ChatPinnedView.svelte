<script lang="ts">
import { tick } from "svelte";
import ChatMessage from "./ChatMessage.svelte";
import { isChatMessageFromCurrentUser, isMentionedForUser } from "./chatClient";
import { LX_MUSIC_SHARE_TAG } from "./chatShareProtocol";
import type { ChatMessageRecord, ChatReadReceipt } from "./chatTypes";
import { useChat } from "./stores/chatContext.svelte";
import ChatWindowOverlays from "./window/ChatWindowOverlays.svelte";
import type { MobileActionTarget } from "./window/windowHelpers";

interface Props {
	roomId: string;
	focusUid?: string;
	onJumpToMessage: (msgUid: string) => void;
}

const { roomId, focusUid = "", onJumpToMessage }: Props = $props();

const { config, session, room, music, engine } = useChat();

const RECALL_WINDOW_MS = 5 * 60_000;
const EMPTY_RECEIPTS: ChatReadReceipt[] = [];

let listEl = $state<HTMLDivElement | null>(null);
let highlightedUid = $state("");
let highlightTimer: ReturnType<typeof setTimeout> | undefined;
let mobileActionTarget = $state<MobileActionTarget | null>(null);
let cardEls = new Map<string, HTMLDivElement>();

const isInterconnectRoom = $derived(roomId === "interconnect");
const isAdmin = $derived(Boolean(session.currentUser?.isAdmin));

const pinnedMessages = $derived.by(() => {
	if (!room.pinnedUids || room.pinnedUids.length === 0) return [];
	return room.pinnedUids
		.map(
			(uid) =>
				room.messages.find((m) => m.msgUid === uid) ??
				room.pinnedDetails.find((m) => m.msgUid === uid),
		)
		.filter((m): m is ChatMessageRecord => Boolean(m));
});

function registerCard(node: HTMLDivElement, uid: string) {
	let currentUid = uid;
	cardEls.set(currentUid, node);
	return {
		update(nextUid: string) {
			if (nextUid !== currentUid) {
				cardEls.delete(currentUid);
				currentUid = nextUid;
				cardEls.set(currentUid, node);
			}
		},
		destroy() {
			cardEls.delete(currentUid);
		},
	};
}

function triggerHighlight(uid: string) {
	clearTimeout(highlightTimer);
	highlightedUid = uid;
	highlightTimer = setTimeout(() => {
		if (highlightedUid === uid) {
			highlightedUid = "";
		}
	}, 1800);
}

$effect(() => {
	// 打开置顶面板即视为已浏览当前房间的新置顶，收起顶部横幅并同步已读状态
	if (room.currentRoom === roomId && room.unreadPinnedCount > 0) {
		room.markPinnedRead();
	}
});

$effect(() => {
	const targetUid = focusUid;
	if (!targetUid) return;
	const exists = pinnedMessages.some((m) => m.msgUid === targetUid);
	if (!exists) return;
	void tick().then(() => {
		const el = cardEls.get(targetUid);
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "nearest" });
			triggerHighlight(targetUid);
		}
	});
});

$effect(() => {
	return () => {
		clearTimeout(highlightTimer);
		mobileActionTarget = null;
	};
});

function handleOpenMobileActions(
	message: ChatMessageRecord,
	meta: Omit<MobileActionTarget, "message">,
) {
	mobileActionTarget = { message, ...meta };
}

function handleOpenThreadFromPinned(message: ChatMessageRecord) {
	if (message.kind !== "user") return;
	const rootUid = message.threadRootUid || message.msgUid;
	const rootMsg =
		room.messages.find((m) => m.msgUid === rootUid) ??
		room.pinnedDetails.find((m) => m.msgUid === rootUid) ??
		(rootUid === message.msgUid ? message : null);
	session.openThreadInspector(roomId, rootUid, rootMsg, "", true);
}
</script>

<div class="chat-thread-panel-body">
  <div class="relative flex-1 min-h-0 flex flex-col overflow-hidden">
    <div
      bind:this={listEl}
      data-chat-message-scroll
      class="chat-thread-scroll custom-scrollbar"
    >
      <div class="chat-thread-scroll-content">
        {#if pinnedMessages.length === 0}
          <div class="chat-thread-root-card flex flex-col items-center justify-center text-center py-8 px-4 gap-2">
            <span class="chat-inspector-title-icon w-9! h-9! rounded-xl!" aria-hidden="true">
              <svg class="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="12" y1="17" x2="12" y2="22" />
                <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
              </svg>
            </span>
            <span class="text-xs font-semibold text-[var(--deep-text)] dark:text-white/90">
              当前房间暂无置顶消息
            </span>
            <span class="text-[11px] text-[var(--chat-meta-color)] max-w-[16rem] leading-relaxed">
              管理员置顶的重要消息会集中展示在这里，方便随时查阅。
            </span>
          </div>
        {:else}
          <div class="flex flex-col gap-7 pt-3 pb-3">
            {#each pinnedMessages as msg (msg.msgUid)}
              {@const msgIsSelf = isChatMessageFromCurrentUser(msg, session.currentUser)}
              {@const isFocused = highlightedUid === msg.msgUid}
              {@const nowMs = Date.now()}
              {@const canRecallMsg = Boolean(
                session.currentUser &&
                  msg.kind === "user" &&
                  (isAdmin || (msgIsSelf && nowMs - msg.createdAt <= RECALL_WINDOW_MS)),
              )}
              {@const canEditMsg = Boolean(
                session.currentUser &&
                  msg.kind === "user" &&
                  (isAdmin || (msgIsSelf && nowMs - msg.createdAt <= 15 * 60 * 1000)),
              )}
              {@const canDeleteMsg = Boolean(
                session.currentUser &&
                  msg.kind === "user" &&
                  isAdmin &&
                  roomId !== "interconnect",
              )}
              <div use:registerCard={msg.msgUid} class="chat-thread-msg-row">
                <ChatMessage
                  message={msg}
                  isSelf={msgIsSelf}
                  isHighlighted={isFocused}
                  isPinned={true}
                  isMentionedMe={isMentionedForUser(msg, session.currentUser)}
                  currentUserKey={session.currentUser?.userKey || ""}
                  {isAdmin}
                  {isInterconnectRoom}
                  inThreadView={true}
                  canRecall={canRecallMsg}
                  canEdit={canEditMsg}
                  canDelete={canDeleteMsg}
                  stickerMap={room.stickerMap}
                  stickerPacks={room.stickerPacks}
                  chatServerUrl={config.normalizedChatServer}
                  interconnectSites={engine.effectiveInterconnectSites}
                  userNameMap={engine.userNameMap}
                  userProfileMap={engine.userProfileMap}
                  readReceipts={room.readReceipts[msg.msgUid] ?? EMPTY_RECEIPTS}
                  musicState={msg.content.includes(LX_MUSIC_SHARE_TAG) ? music.musicState : null}
                  playlistAuth={session.currentAuth}
                  onEnqueueTrack={(track, anchor) => engine.enqueueTrack(track, anchor)}
                  onRequireAuth={() => session.openAuthModal()}
                  onFavoriteChanged={() => music.bumpPlaylistRefresh()}
                  onJumpToMessage={(uid) => onJumpToMessage(uid)}
                  onLocateMain={(uid) => onJumpToMessage(uid)}
                  onOpenThread={handleOpenThreadFromPinned}
                  onPin={(uid, wasPinned) => engine.pinMessage(uid, wasPinned)}
                  onRecall={(uid) => engine.recallMessage(uid)}
                  onDelete={(uid) => engine.deleteMessage(uid)}
                  onReaction={(uid, k) => engine.toggleReaction(uid, k)}
                  onVotePoll={(p, a) => engine.votePoll(p, a)}
                  onEndPoll={(p) => engine.endPoll(p)}
                  onOpenUserProfile={(seed) => engine.openUserProfile(seed)}
                  onMention={(name, userKey) => engine.mentionUser(name, userKey)}
                  onNotify={(text, tone) => session.showNotice(text, tone)}
                  onViewSource={(m) => session.openSourceModal(m)}
                  onOpenMobileActions={handleOpenMobileActions}
                />
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </div>

  <ChatWindowOverlays
    isDraggingFiles={false}
    onCenterWallpaperDrop={() => {}}
    {mobileActionTarget}
    inThreadView={true}
    onCloseMobileActions={() => {
      mobileActionTarget = null;
    }}
    onOpenThread={handleOpenThreadFromPinned}
    onViewSource={(msg) => session.openSourceModal(msg)}
  />
</div>
