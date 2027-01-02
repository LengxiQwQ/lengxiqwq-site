<script lang="ts">
import { onMount, tick } from "svelte";
import { saveDevPanelWallpaperPreview } from "./chatAppearance";
import {
	type ChatActiveThreadItem,
	type ChatMessageRecord,
	type ChatThreadSummary,
	RECENT_CHAT_WINDOW_MS,
} from "./chatTypes";
import { isMentionedForUser } from "./services/format";
import { getLocalSiteChatBadge } from "./services/identity";
import { getChatAttachmentKind } from "./stickerLoader";
import { useChat } from "./stores/chatContext.svelte";
import ChatComposer from "./window/ChatComposer.svelte";
import ChatMessageTimeline from "./window/ChatMessageTimeline.svelte";
import ChatPinnedBar from "./window/ChatPinnedBar.svelte";
import ChatWindowHeader from "./window/ChatWindowHeader.svelte";
import ChatWindowOverlays from "./window/ChatWindowOverlays.svelte";
import {
	classifyAccountTransition,
	normalizeChatDraftOwnerKey,
	purgeAllOwnerScopedCaches,
} from "./window/chatDraftScope";
import type { MobileActionTarget } from "./window/windowHelpers";

interface Props {
	splitRoomPanelId: string;
	splitRoomOpen: boolean;
	onToggleSplitRoom: (
		event: MouseEvent & { currentTarget: HTMLButtonElement },
	) => void;
}

const { splitRoomPanelId, splitRoomOpen, onToggleSplitRoom }: Props = $props();

const { session, room, music, engine } = useChat();

let headerRef = $state<ReturnType<typeof ChatWindowHeader> | null>(null);
let timelineRef = $state<ReturnType<typeof ChatMessageTimeline> | null>(null);
let composerRef = $state<ReturnType<typeof ChatComposer> | null>(null);

let chatHeaderStackHeight = $state(54);
let nowMs = $state(Date.now());
let unreadMentionUids = $state<string[]>([]);
let locatingUid = $state("");

let replyingTo = $state<ChatMessageRecord | null>(null);
let editingMessage = $state<ChatMessageRecord | null>(null);
let mobileActionTarget = $state<MobileActionTarget | null>(null);

let isDraggingFiles = $state(false);
let dragCounter = 0;

let lastRoomId = "";
let lastAccountScope: { ownerKey: string; roomId: string } | null = null;

const localSiteName = $derived(
	getLocalSiteChatBadge(engine.effectiveInterconnectSites) || "冷汐的杂货铺",
);

const recentCutoffMs = $derived(
	nowMs + music.clockOffsetMs - RECENT_CHAT_WINDOW_MS,
);

const loadedMainRootIds = $derived.by(() => {
	const set = new Set<string>();
	for (const msg of room.baseFilteredMessages) {
		if (msg.threadRootUid) continue;
		if (msg.msgUid) set.add(msg.msgUid);
		if (msg.matrixEventId) set.add(msg.matrixEventId);
	}
	return set;
});

const liveThreadSummaryMap = $derived.by(() => {
	const idToCanonicalRoot = new Map<string, string>();
	const rootMsgByUid = new Map<string, ChatMessageRecord>();
	for (const m of room.messages) {
		if (m.threadRootUid) continue;
		if (m.msgUid) {
			idToCanonicalRoot.set(m.msgUid, m.msgUid);
			rootMsgByUid.set(m.msgUid, m);
		}
		if (m.matrixEventId) {
			idToCanonicalRoot.set(m.matrixEventId, m.msgUid);
		}
	}

	const repliesByRoot = new Map<string, ChatMessageRecord[]>();
	for (const m of room.messages) {
		if (!m.threadRootUid) continue;
		const canonical = idToCanonicalRoot.get(m.threadRootUid) || m.threadRootUid;
		let arr = repliesByRoot.get(canonical);
		if (!arr) {
			arr = [];
			repliesByRoot.set(canonical, arr);
		}
		arr.push(m);
	}

	const result = new Map<string, ChatThreadSummary>();
	const allRootKeys = new Set<string>();
	for (const m of room.messages) {
		if (!m.threadRootUid && m.threadSummary && m.threadSummary.count > 0) {
			allRootKeys.add(m.msgUid);
		}
	}
	for (const key of repliesByRoot.keys()) {
		allRootKeys.add(key);
	}

	for (const rootKey of allRootKeys) {
		const rootMsg = rootMsgByUid.get(rootKey);
		const serverSummary = rootMsg?.threadSummary ?? null;
		const liveReplies = (repliesByRoot.get(rootKey) ?? [])
			.slice()
			.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

		if (liveReplies.length === 0) {
			if (serverSummary && serverSummary.count > 0) {
				result.set(rootKey, serverSummary);
			}
			continue;
		}

		const latestLive = liveReplies[liveReplies.length - 1];
		const serverLatestTs = serverSummary?.latestReply?.createdAt || 0;
		const newerThanServerCount = serverSummary
			? liveReplies.filter(
					(r) =>
						(r.createdAt || 0) > serverLatestTs &&
						r.msgUid !== serverSummary.latestReply?.msgUid,
				).length
			: 0;
		const count = serverSummary
			? Math.max(liveReplies.length, serverSummary.count + newerThanServerCount)
			: liveReplies.length;

		const latestReply =
			!serverSummary?.latestReply ||
			(latestLive.createdAt || 0) >= serverLatestTs
				? {
						msgUid: latestLive.msgUid,
						userKey: latestLive.userKey || "",
						name: latestLive.name || "房友",
						avatar: latestLive.avatar || "",
						content: (latestLive.content || "")
							.replace(/\s+/g, " ")
							.trim()
							.slice(0, 120),
						attachmentKind: getChatAttachmentKind(latestLive.attachments),
						createdAt: latestLive.createdAt || 0,
					}
				: serverSummary.latestReply;

		const participantsMap = new Map<
			string,
			{ userKey: string; name: string; avatar: string }
		>();
		for (const p of serverSummary?.participants ?? []) {
			const pKey = p.userKey || p.name;
			if (pKey && !participantsMap.has(pKey) && participantsMap.size < 4) {
				participantsMap.set(pKey, p);
			}
		}
		for (const r of liveReplies) {
			const pKey = r.userKey || r.name || r.msgUid;
			if (pKey && !participantsMap.has(pKey) && participantsMap.size < 4) {
				participantsMap.set(pKey, {
					userKey: r.userKey || "",
					name: r.name || "房友",
					avatar: r.avatar || "",
				});
			}
		}

		result.set(rootKey, {
			count,
			latestReply,
			participants: Array.from(participantsMap.values()),
		});
	}

	return result;
});

const mergedActiveThreads = $derived.by<ChatActiveThreadItem[]>(() => {
	const cutoff = recentCutoffMs;
	const recalledIds = new Set<string>();
	for (const m of room.messages) {
		if (m.recalledMsgUid) recalledIds.add(m.recalledMsgUid);
	}
	const byRoot = new Map<string, ChatActiveThreadItem>();
	for (const item of room.activeThreads) {
		if (!item?.rootUid || !item.summary || item.summary.count <= 0) continue;
		if (recalledIds.has(item.rootUid)) continue;
		if ((item.summary.latestReply?.createdAt || 0) < cutoff) continue;
		byRoot.set(item.rootUid, item);
	}
	const rootMsgMap = new Map<string, ChatMessageRecord>();
	for (const m of room.messages) {
		if (!m.threadRootUid) {
			rootMsgMap.set(m.msgUid, m);
			if (m.matrixEventId) rootMsgMap.set(m.matrixEventId, m);
		}
	}
	for (const [rootUid, summary] of liveThreadSummaryMap.entries()) {
		if (!summary || summary.count <= 0) continue;
		if (recalledIds.has(rootUid)) continue;
		if ((summary.latestReply?.createdAt || 0) < cutoff) continue;
		const existing = byRoot.get(rootUid);
		const rootMessage =
			rootMsgMap.get(rootUid) ?? existing?.rootMessage ?? null;
		const canonicalUid = rootMessage?.msgUid || rootUid;
		byRoot.set(canonicalUid, {
			rootUid: canonicalUid,
			rootMessage,
			summary,
		});
	}
	return Array.from(byRoot.values()).sort(
		(a, b) =>
			(b.summary.latestReply?.createdAt || 0) -
			(a.summary.latestReply?.createdAt || 0),
	);
});

const mentionsToMe = $derived.by<ChatMessageRecord[]>(() => {
	if (!session.currentUser) return [];
	const recalledIds = new Set<string>();
	for (const m of room.messages) {
		if (m.recalledMsgUid) recalledIds.add(m.recalledMsgUid);
	}
	const byUid = new Map<string, ChatMessageRecord>();
	for (const m of room.recentMentions) {
		if (!m?.msgUid || recalledIds.has(m.msgUid)) continue;
		if ((m.createdAt || 0) < recentCutoffMs) continue;
		if (isMentionedForUser(m, session.currentUser)) byUid.set(m.msgUid, m);
	}
	for (const m of room.messages) {
		if (!m?.msgUid || recalledIds.has(m.msgUid)) continue;
		if ((m.createdAt || 0) < recentCutoffMs) continue;
		if (isMentionedForUser(m, session.currentUser)) {
			byUid.set(m.msgUid, m);
		} else {
			byUid.delete(m.msgUid);
		}
	}
	return Array.from(byUid.values()).sort(
		(a, b) => (a.createdAt || 0) - (b.createdAt || 0),
	);
});

// 房间切换或消息撤回时同步清理回复和移动端操作表
$effect(() => {
	const currentRoomId = room.currentRoom;
	const msgs = room.messages;

	if (lastRoomId !== currentRoomId) {
		lastRoomId = currentRoomId;
		replyingTo = null;
		editingMessage = null;
		mobileActionTarget = null;
		headerRef?.resetForRoom();
	}

	if (
		replyingTo &&
		!msgs.some((m) => m.msgUid === replyingTo?.msgUid && !m.isRedacted)
	) {
		replyingTo = null;
	}
	if (mobileActionTarget) {
		const activeTarget = msgs.find(
			(m) => m.msgUid === mobileActionTarget?.message.msgUid,
		);
		if (
			!activeTarget ||
			(session.currentUser?.isAdmin && activeTarget.isRedacted)
		) {
			mobileActionTarget = null;
		}
	}
});

// 登出、跨账号切换或同拍登录并换房时同步清理回复、编辑和移动端操作表（仅同房 "" -> userA 首登保留）
$effect(() => {
	const nextOwnerKey = normalizeChatDraftOwnerKey(session.currentUser?.userKey);
	const currentRoomId = room.currentRoom;
	if (lastAccountScope === null) {
		lastAccountScope = { ownerKey: nextOwnerKey, roomId: currentRoomId };
		return;
	}
	const transition = classifyAccountTransition(
		lastAccountScope.ownerKey,
		nextOwnerKey,
	);
	const roomChanged = lastAccountScope.roomId !== currentRoomId;
	if (transition === "logout" || transition === "switch") {
		purgeAllOwnerScopedCaches(lastAccountScope.ownerKey);
		replyingTo = null;
		editingMessage = null;
		mobileActionTarget = null;
	} else if (transition === "login" && roomChanged) {
		replyingTo = null;
		editingMessage = null;
		mobileActionTarget = null;
	}
	lastAccountScope = { ownerKey: nextOwnerKey, roomId: currentRoomId };
});

function handleStartReply(msg: ChatMessageRecord) {
	if (!session.currentUser) {
		session.openAuthModal();
		return;
	}
	replyingTo = msg;
	void tick().then(() => {
		composerRef?.focusInput(false);
	});
}

function handleStartEdit(msg: ChatMessageRecord) {
	editingMessage = msg;
	composerRef?.setInputDraft(
		{
			content: msg.content,
			mentionEntities: msg.mentionEntities ?? [],
		},
		{ isEditingSeed: true },
	);
	composerRef?.focusInput(true);
}

function handleOpenThread(message: ChatMessageRecord) {
	const rootUid = message.threadRootUid || message.msgUid;
	const rootMsg = message.threadRootUid
		? (room.messages.find(
				(m) =>
					m.msgUid === message.threadRootUid ||
					m.matrixEventId === message.threadRootUid,
			) ?? null)
		: message;
	session.openThreadInspector(room.currentRoom, rootUid, rootMsg, "");
	headerRef?.closeAllHeaderMenus();
}

function handleOpenThreadByUid(
	rootUid: string,
	knownRoot?: ChatMessageRecord | null,
) {
	if (!rootUid) return;
	const rootMsg =
		knownRoot ??
		room.messages.find(
			(m) => m.msgUid === rootUid || m.matrixEventId === rootUid,
		) ??
		null;
	session.openThreadInspector(room.currentRoom, rootUid, rootMsg, "");
	headerRef?.closeAllHeaderMenus();
}

function handleOpenThreadWithJump(
	rootUid: string,
	rootMsg: ChatMessageRecord | null,
	jumpUid: string,
) {
	session.openThreadInspector(room.currentRoom, rootUid, rootMsg, jumpUid);
	headerRef?.closeAllHeaderMenus();
}

function handleViewSource(message: ChatMessageRecord) {
	session.openSourceModal(message);
}

function handleOpenMobileActions(
	message: ChatMessageRecord,
	meta: Omit<MobileActionTarget, "message">,
) {
	mobileActionTarget = { message, ...meta };
}

function resetOuterDrag() {
	isDraggingFiles = false;
	dragCounter = 0;
}

function handleDragEnter(e: DragEvent) {
	e.preventDefault();
	e.stopPropagation();
	if (e.dataTransfer?.types?.includes("Files")) {
		dragCounter++;
		isDraggingFiles = true;
	}
}

function handleDragOver(e: DragEvent) {
	e.preventDefault();
	e.stopPropagation();
	if (e.dataTransfer) {
		e.dataTransfer.dropEffect = "copy";
	}
}

function handleDragLeave(e: DragEvent) {
	e.preventDefault();
	e.stopPropagation();
	dragCounter--;
	if (dragCounter <= 0) {
		dragCounter = 0;
		isDraggingFiles = false;
	}
}

function handleDrop(e: DragEvent) {
	e.preventDefault();
	e.stopPropagation();
	resetOuterDrag();

	if (!session.currentUser) {
		session.openAuthModal();
		return;
	}

	const files = e.dataTransfer?.files;
	if (!files || files.length === 0) return;

	const fileList = Array.from(files);
	const imageFiles = fileList.filter((f) => f.type.startsWith("image/"));
	const otherFiles = fileList.filter((f) => !f.type.startsWith("image/"));

	if (imageFiles.length > 0) {
		void composerRef?.processImageFiles(imageFiles);
	}
	if (otherFiles.length > 0) {
		void composerRef?.processMediaFiles(otherFiles);
	}
}

async function handleCenterWallpaperDrop(e: DragEvent) {
	if (!import.meta.env.DEV) return;
	e.preventDefault();
	e.stopPropagation();
	resetOuterDrag();
	const files = Array.from(e.dataTransfer?.files || []);
	const imageFile = files.find((f) => f.type.startsWith("image/"));
	if (!imageFile) {
		session.showNotice("请拖入图片文件以预览聊天区壁纸");
		return;
	}
	try {
		await saveDevPanelWallpaperPreview("center", imageFile);
		session.showNotice(`已更新中间聊天区壁纸预览：${imageFile.name}`);
	} catch (err) {
		session.showNotice(
			`保存中间聊天区壁纸预览失败：${err instanceof Error ? err.message : "本地存储不可用"}`,
			"error",
		);
	}
}

onMount(() => {
	const handlePointerDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement | null;
		if (!target) return;
		if (e.button === 0) {
			const sel = window.getSelection();
			if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
				const anchorEl =
					sel.anchorNode instanceof Element
						? sel.anchorNode
						: sel.anchorNode?.parentElement;
				const isInEditableSelection = Boolean(
					anchorEl?.closest("input, textarea, [contenteditable]"),
				);
				const isInSelectableArea = Boolean(
					target.closest(
						"input, textarea, select, [contenteditable], .chat-input-box, .chat-thread-textarea, .chat-json-pre, .chat-source-meta-id, .chat-bubble .chat-md-body, .chat-bubble .chat-md-pre-wrap, .chat-bubble .chat-reply-quote-text",
					),
				);
				if (!isInEditableSelection && !isInSelectableArea) {
					sel.removeAllRanges();
				}
			}
		}
		if (!composerRef?.containsTarget(target)) {
			composerRef?.closePopovers();
		}
		if (!headerRef?.containsMenuTarget(target)) {
			headerRef?.closeAllHeaderMenus();
		}
	};

	const handleDocKeydown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			headerRef?.handleEscapeFromMoreMenu(e.target);
			headerRef?.closeAllHeaderMenus();
			mobileActionTarget = null;
			composerRef?.closePopovers();
		}
	};

	const preventWindowDrag = (e: DragEvent) => {
		if (e.dataTransfer?.types?.includes("Files")) {
			e.preventDefault();
		}
	};

	const recentWindowTimer = window.setInterval(() => {
		if (!document.hidden) {
			nowMs = Date.now();
		}
	}, 60_000);

	const handleVisibilitySync = () => {
		if (!document.hidden) {
			nowMs = Date.now();
		}
	};

	window.addEventListener("dragover", preventWindowDrag);
	window.addEventListener("drop", preventWindowDrag);
	document.addEventListener("pointerdown", handlePointerDown);
	document.addEventListener("keydown", handleDocKeydown);
	document.addEventListener("visibilitychange", handleVisibilitySync);

	return () => {
		window.clearInterval(recentWindowTimer);
		window.removeEventListener("dragover", preventWindowDrag);
		window.removeEventListener("drop", preventWindowDrag);
		document.removeEventListener("pointerdown", handlePointerDown);
		document.removeEventListener("keydown", handleDocKeydown);
		document.removeEventListener("visibilitychange", handleVisibilitySync);
	};
});
</script>

<div
  class="flex flex-col h-full w-full min-h-0 relative"
  style:--chat-header-stack-height={`${chatHeaderStackHeight || 54}px`}
  ondragenter={handleDragEnter}
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
>
  <ChatWindowOverlays
    {isDraggingFiles}
    onCenterWallpaperDrop={(e) => void handleCenterWallpaperDrop(e)}
    {mobileActionTarget}
    onCloseMobileActions={() => {
      mobileActionTarget = null;
    }}
    onStartReply={handleStartReply}
    onStartEdit={handleStartEdit}
    onOpenThread={handleOpenThread}
    onViewSource={handleViewSource}
  />

  <div class="chat-header-stack" bind:clientHeight={chatHeaderStackHeight}>
    <ChatWindowHeader
      bind:this={headerRef}
      {splitRoomPanelId}
      {splitRoomOpen}
      {onToggleSplitRoom}
      {mergedActiveThreads}
      {mentionsToMe}
      {unreadMentionUids}
      mergedMentionCandidates={engine.mergedMentionCandidates}
      {nowMs}
      onOpenThreadByUid={handleOpenThreadByUid}
      onLocateFeedMessage={(msg) => void timelineRef?.locateFeedMessage(msg)}
      onJumpToMessage={(uid, smooth) => void timelineRef?.jumpToMessage(uid, smooth)}
    />
    <ChatPinnedBar />
  </div>

  <ChatMessageTimeline
    bind:this={timelineRef}
    {chatHeaderStackHeight}
    {liveThreadSummaryMap}
    {loadedMainRootIds}
    userProfileMap={engine.userProfileMap}
    userNameMap={engine.userNameMap}
    {nowMs}
    bind:unreadMentionUids
    bind:locatingUid
    onSyncNow={() => {
      nowMs = Date.now();
    }}
    onStartReply={handleStartReply}
    onStartEdit={handleStartEdit}
    onOpenThread={handleOpenThread}
    onOpenThreadByUid={handleOpenThreadByUid}
    onOpenThreadWithJump={handleOpenThreadWithJump}
    onViewSource={handleViewSource}
    onOpenMobileActions={handleOpenMobileActions}
    onCloseHeaderMenus={() => headerRef?.closeAllHeaderMenus()}
  />

  <ChatComposer
    bind:this={composerRef}
    mergedMentionCandidates={engine.mergedMentionCandidates}
    {localSiteName}
    {replyingTo}
    {editingMessage}
    onClearReply={() => {
      replyingTo = null;
    }}
    onClearEdit={() => {
      editingMessage = null;
    }}
    onDidSend={() => {
      timelineRef?.clearUnreadDivider();
      void timelineRef?.scrollToBottom();
    }}
    onResetOuterDrag={resetOuterDrag}
  />
</div>
