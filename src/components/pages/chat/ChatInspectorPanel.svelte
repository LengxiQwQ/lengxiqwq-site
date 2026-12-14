<script lang="ts">
import ChatPinnedView from "./ChatPinnedView.svelte";
import ChatThreadView from "./ChatThreadView.svelte";
import ChatTooltip from "./ChatTooltip.svelte";
import { useChat } from "./stores/chatContext.svelte";
import { formatCandidateMentionName } from "./window/windowHelpers";

interface Props {
	placement: "split" | "center";
}

const { placement }: Props = $props();

const { config, session, room, music, engine } = useChat();

let panelEl: HTMLElement | null = $state(null);
let threadReplyCount = $state(0);

const activeRoute = $derived(session.currentInspector);
const activeThread = $derived(
	activeRoute?.kind === "thread" ? activeRoute : null,
);
const activePinned = $derived(
	activeRoute?.kind === "pinned" ? activeRoute : null,
);
const isMobilePinned = $derived(
	Boolean(activePinned && session.isMobileLayout),
);
const isInterconnectRoom = $derived(room.currentRoom === "interconnect");
const pinnedCount = $derived(room.pinnedUids?.length ?? 0);

const headerTitle = $derived.by(() => {
	if (activeRoute?.kind === "thread") return "线程回复";
	if (activeRoute?.kind === "pinned") return "置顶消息";
	return "详情面板";
});

const headerSubtitle = $derived.by(() => {
	if (activeThread) {
		const proto = isInterconnectRoom ? "Matrix 线程" : "站内线程";
		return threadReplyCount > 0
			? `${proto} · ${threadReplyCount} 条回复`
			: proto;
	}
	if (activePinned) {
		const roomName = room.activeMeta.name || "当前房间";
		return pinnedCount > 0
			? `${roomName} · 共 ${pinnedCount} 条置顶`
			: `${roomName} · 暂无置顶`;
	}
	return "";
});

function handleLocateRootInMain() {
	if (!activeThread?.rootUid) return;
	const targetUid = activeThread.rootUid;
	if (placement === "center") {
		session.closeInspector();
	}
	session.targetMessageUid = targetUid;
}

function handleJumpFromThread(msgUid: string) {
	if (!msgUid) return;
	if (placement === "center") {
		session.closeInspector();
	}
	session.targetMessageUid = msgUid;
}

function handlePanelKeydown(event: KeyboardEvent) {
	if (
		event.key !== "Escape" ||
		event.defaultPrevented ||
		event.isComposing ||
		document.querySelector(".chat-modal-backdrop, .fancybox__container")
	) {
		return;
	}
	if (!panelEl?.contains(document.activeElement)) return;
	event.preventDefault();
	if (session.canInspectorGoBack) {
		session.popInspector();
	} else {
		session.closeInspector();
	}
}
</script>

<aside
  bind:this={panelEl}
  class="chat-inspector-root relative z-1 flex-1 min-h-0 flex flex-col overflow-hidden"
  aria-label={headerTitle}
  onkeydown={handlePanelKeydown}
>
  <header class="chat-panel-header chat-inspector-header shrink-0 px-3.5 sm:px-4">
    <div class="flex items-center gap-2 min-w-0 flex-1">
      {#if isMobilePinned}
        <button
          type="button"
          class="chat-tool-btn w-11! h-11! rounded-[10px]! shrink-0"
          aria-label="关闭置顶消息"
          onclick={() => session.closeInspector()}
        >
          <svg class="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      {:else if session.canInspectorGoBack}
          <button
            type="button"
            class="chat-stats-back-btn shrink-0"
            aria-label="返回上一级面板"
            onclick={() => session.popInspector()}
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span>返回</span>
          </button>
        {:else if placement === "center"}
          <button
            type="button"
            class="chat-stats-back-btn shrink-0 {session.inspectorUnreadMainCount > 0 ? 'has-unread' : ''}"
            onclick={() => session.closeInspector()}
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span>返回主线</span>
            {#if session.inspectorUnreadMainCount > 0}
              <span class="chat-stats-back-badge">
                {session.inspectorUnreadMainCount > 99 ? "99+" : session.inspectorUnreadMainCount}
              </span>
            {/if}
          </button>
        {/if}

      <div class="min-w-0 flex items-center gap-2">
        <span class="chat-inspector-title-icon shrink-0" aria-hidden="true">
          {#if activePinned}
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" y1="17" x2="12" y2="22" />
              <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
            </svg>
          {:else}
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M8 9h8" />
              <path d="M8 13h5" />
            </svg>
          {/if}
        </span>
        <div class="min-w-0 flex flex-col">
          <h2 class="text-sm font-bold text-[var(--deep-text)] dark:text-white/95 m-0 truncate leading-tight">
            {headerTitle}
          </h2>
          {#if headerSubtitle}
            <span class="text-[11px] text-[var(--chat-meta-color)] truncate leading-tight mt-0.5">
              {headerSubtitle}
            </span>
          {/if}
        </div>
      </div>
    </div>

    <div class="flex items-center gap-1 shrink-0">
      {#if activeThread}
        <ChatTooltip text="定位主题原消息" position="bottom">
          <button
            type="button"
            class="chat-tool-btn w-7! h-7! rounded-lg!"
            aria-label="定位主题原消息"
            onclick={handleLocateRootInMain}
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v3" />
              <path d="M12 19v3" />
              <path d="M2 12h3" />
              <path d="M19 12h3" />
            </svg>
          </button>
        </ChatTooltip>

        <ChatTooltip text="窗口显示" position="bottom">
          <button
            type="button"
            class="chat-tool-btn w-7! h-7! rounded-lg!"
            aria-label="窗口显示"
            onclick={() => session.setTemporaryThreadDisplayMode("modal")}
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M15 3h6v6" />
              <path d="M10 14 21 3" />
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
          </button>
        </ChatTooltip>
      {/if}

      {#if placement === "split"}
        <button
          type="button"
          class="chat-tool-btn w-7! h-7! rounded-lg!"
          aria-label={activePinned ? "关闭置顶面板" : "关闭线程面板"}
          onclick={() => session.closeInspector()}
        >
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      {/if}
    </div>
  </header>

  <div class="flex-1 min-h-0 flex flex-col overflow-hidden">
    {#if activeThread}
      <ChatThreadView
        active={true}
        variant="panel"
        roomId={activeThread.roomId || room.currentRoom}
        rootUid={activeThread.rootUid}
        initialRootMessage={activeThread.initialRoot}
        targetMessageUid={activeThread.jumpUid}
        onJumpToMessage={handleJumpFromThread}
        onSummaryChange={(count) => {
          threadReplyCount = count;
        }}
        roomMessages={room.messages}
        currentUser={session.currentUser}
        mentionCandidates={engine.mergedMentionCandidates}
        formatMentionLabel={formatCandidateMentionName}
        isInterconnectRoom={isInterconnectRoom}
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
    {:else if activePinned}
      <ChatPinnedView
        roomId={activePinned.roomId || room.currentRoom}
        focusUid={activePinned.focusUid}
        onJumpToMessage={handleJumpFromThread}
      />
    {/if}
  </div>
</aside>
