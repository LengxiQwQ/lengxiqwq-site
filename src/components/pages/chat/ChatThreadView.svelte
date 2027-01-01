<script module lang="ts">
import type { ChatMessageRecord } from "./chatTypes";
import {
	purgeOwnedEntriesFromMap,
	registerOwnerScopedCleanup,
} from "./window/chatDraftScope";

const threadReplyTargetCache = new Map<string, ChatMessageRecord | null>();
registerOwnerScopedCleanup((ownerKey) => {
	purgeOwnedEntriesFromMap(threadReplyTargetCache, ownerKey);
});
</script>

<script lang="ts">
import { onMount, tick, untrack } from "svelte";
import type { InterconnectSite } from "@/types/chatConfig";
import ChatMessage from "./ChatMessage.svelte";
import { useChat } from "./stores/chatContext.svelte";
import {
	fetchThreadMessages,
	isChatMessageFromCurrentUser,
	isGroupedContinuationMessage,
	isMentionedForUser,
} from "./chatClient";
import { LX_MUSIC_SHARE_TAG } from "./chatShareProtocol";
import type {
	ChatMentionCandidate,
	ChatMentionEntity,
	ChatReadReceipt,
	ChatSessionUser,
	ChatUserDetailSeed,
	ImageAttachment,
	RoomMusicState,
} from "./chatTypes";
import type { ChatMusicTrack } from "./musicTypes";
import type { PlaylistAuth } from "./playlistClient";
import {
	formatChatReplyPreview,
	getChatAttachmentKind,
	getChatAttachmentLabel,
	type StickerItem,
	type StickerPack,
} from "./stickerLoader";
import ChatComposer from "./window/ChatComposer.svelte";
import {
	buildThreadScopeKey,
	normalizeChatDraftOwnerKey,
	purgeAllOwnerScopedCaches,
	resolveThreadReplyScopeTransition,
	type ThreadReplyScope,
} from "./window/chatDraftScope";
import ChatWindowOverlays from "./window/ChatWindowOverlays.svelte";
import type { MobileActionTarget } from "./window/windowHelpers";

interface Props {
	active: boolean;
	variant?: "panel" | "modal";
	roomId: string;
	rootUid: string;
	initialRootMessage?: ChatMessageRecord | null;
	targetMessageUid?: string;
	onJumpToMessage?: (msgUid: string) => void;
	onSummaryChange?: (count: number) => void;
	roomMessages: ChatMessageRecord[];
	currentUser: ChatSessionUser | null;
	mentionCandidates: ChatMentionCandidate[];
	formatMentionLabel?: (candidate: ChatMentionCandidate) => string;
	isInterconnectRoom?: boolean;
	chatServerUrl?: string;
	interconnectSites?: InterconnectSite[];
	stickerMap: Map<string, StickerItem>;
	stickerPacks?: StickerPack[];
	userNameMap?: Map<string, string>;
	userProfileMap?: Map<string, ChatUserDetailSeed>;
	readReceipts?: Record<string, ChatReadReceipt[]>;
	clockOffsetMs?: number;
	musicState?: RoomMusicState | null;
	playlistAuth?: PlaylistAuth;
	onEnqueueTrack?: (
		track: ChatMusicTrack,
		anchor?: HTMLElement,
	) => Promise<boolean> | void;
	onFavoriteChanged?: () => void;
	onNotify?: (msg: string, tone?: "default" | "error" | "success") => void;
	onMention?: (name: string, userKey?: string) => void;
	onSendMessage?: (
		content: string,
		attachments: ImageAttachment[],
		mentionEntities: ChatMentionEntity[],
		replyToUid?: string,
		threadRootUid?: string,
	) => void;
	onEditMessage?: (
		msgUid: string,
		content: string,
		entities: ChatMentionEntity[],
	) => void;
	onRecallMessage?: (msgUid: string) => void;
	onDeleteMessage: (msgUid: string) => void;
	onReaction?: (msgUid: string, key: string) => void;
	onVotePoll?: (pollUid: string, answerId: string) => void;
	onEndPoll?: (pollUid: string) => void;
	onOpenUserProfile?: (seed: ChatUserDetailSeed) => void;
	onViewSource?: (message: ChatMessageRecord) => void;
	onRequireAuth?: () => void;
}

const {
	active,
	variant = "modal",
	roomId,
	rootUid,
	initialRootMessage = null,
	targetMessageUid = "",
	onJumpToMessage,
	onSummaryChange,
	roomMessages,
	currentUser,
	mentionCandidates,
	isInterconnectRoom = false,
	chatServerUrl = "",
	interconnectSites = [],
	stickerMap,
	stickerPacks = [],
	userNameMap = new Map(),
	userProfileMap = new Map(),
	readReceipts = {},
	clockOffsetMs = 0,
	musicState = null,
	playlistAuth,
	onEnqueueTrack,
	onFavoriteChanged,
	onNotify,
	onMention,
	onRecallMessage,
	onDeleteMessage,
	onReaction,
	onVotePoll,
	onEndPoll,
	onOpenUserProfile,
	onViewSource,
	onRequireAuth,
}: Props = $props();

const RECALL_WINDOW_MS = 5 * 60_000;
const EMPTY_RECEIPTS: ChatReadReceipt[] = [];
const THREAD_BOTTOM_TOLERANCE = 32;
const { engine } = useChat();
const currentOwnerKey = $derived(
	normalizeChatDraftOwnerKey(currentUser?.userKey),
);

let fetchedRoot = $state<ChatMessageRecord | null>(null);
let fetchedReplies = $state<ChatMessageRecord[]>([]);
let loading = $state(false);
let loadError = $state("");
let replyingTarget = $state<ChatMessageRecord | null>(null);
let editingTarget = $state<ChatMessageRecord | null>(null);
let mobileActionTarget = $state<MobileActionTarget | null>(null);

function handleOpenMobileActions(
	message: ChatMessageRecord,
	meta: Omit<MobileActionTarget, "message">,
) {
	mobileActionTarget = { message, ...meta };
}

$effect(() => {
	void rootUid;
	if (!active) {
		mobileActionTarget = null;
	}
	return () => {
		mobileActionTarget = null;
	};
});
let listEl = $state<HTMLDivElement | null>(null);
let listContentEl = $state<HTMLDivElement | null>(null);
let rootCardEl = $state<HTMLDivElement | null>(null);
let isRootOutOfView = $state(false);
let isStickyAtBottom = $state(true);
let composerRef = $state<ReturnType<typeof ChatComposer> | null>(null);

let isDraggingThreadFiles = $state(false);
let threadDragCounter = 0;

let fetchSeq = 0;
let lastReplyCount = 0;
let nowMs = $state(Date.now());
let activeDraftKey = "";
let lastThreadScope: ThreadReplyScope | null = null;
let lastThreadScrollHeight = 0;
let lastThreadClientHeight = 0;
let prevThreadScrollTop = 0;
let threadProgrammaticScrollUntil = 0;
let isThreadUserTouching = false;

$effect(() => {
	if (!active) return;
	const syncNow = () => {
		if (!document.hidden) {
			nowMs = Date.now();
		}
	};
	nowMs = Date.now();
	const timer = window.setInterval(syncNow, 15_000);
	document.addEventListener("visibilitychange", syncNow);
	return () => {
		window.clearInterval(timer);
		document.removeEventListener("visibilitychange", syncNow);
	};
});

async function loadThread(targetRoom: string, targetRootUid: string) {
	const seq = ++fetchSeq;
	loading = true;
	loadError = "";
	if (!chatServerUrl || !targetRootUid) {
		loading = false;
		return;
	}
	try {
		const res = await fetchThreadMessages(
			chatServerUrl,
			targetRoom,
			targetRootUid,
		);
		if (seq !== fetchSeq) return;
		fetchedRoot = res.rootMessage ?? null;
		fetchedReplies = Array.isArray(res.replies) ? res.replies : [];
	} catch (err) {
		if (seq !== fetchSeq) return;
		loadError = err instanceof Error ? err.message : "加载线程回复失败";
	} finally {
		if (seq === fetchSeq) {
			loading = false;
		}
	}
}

$effect(() => {
	if (!active || !rootUid) {
		if (activeDraftKey) {
			threadReplyTargetCache.set(activeDraftKey, replyingTarget);
		}
		activeDraftKey = "";
		fetchSeq += 1;
		loading = false;
		loadError = "";
		fetchedRoot = null;
		fetchedReplies = [];
		replyingTarget = null;
		editingTarget = null;
		lastReplyCount = 0;
		isRootOutOfView = false;
		isDraggingThreadFiles = false;
		threadDragCounter = 0;
		return;
	}

	const ownerKey = untrack(() => currentOwnerKey);
	const nextDraftKey = buildThreadScopeKey(ownerKey, roomId, rootUid) ?? "";
	if (activeDraftKey && activeDraftKey !== nextDraftKey) {
		threadReplyTargetCache.set(activeDraftKey, replyingTarget);
	}
	activeDraftKey = nextDraftKey;

	fetchedRoot = initialRootMessage ?? null;
	fetchedReplies = [];
	editingTarget = null;
	lastReplyCount = 0;
	isRootOutOfView = false;
	isStickyAtBottom = !targetMessageUid;
	lastThreadScrollHeight = 0;
	lastThreadClientHeight = 0;
	prevThreadScrollTop = 0;
	replyingTarget = nextDraftKey
		? (threadReplyTargetCache.get(nextDraftKey) ?? null)
		: null;

	void tick().then(() => {
		if (activeDraftKey !== nextDraftKey) return;
		if (listEl && !targetMessageUid && threadReplies.length === 0) {
			listEl.scrollTop = 0;
		}
	});

	void loadThread(roomId, rootUid);
});

$effect(() => {
	const nextScope: ThreadReplyScope = {
		ownerKey: currentOwnerKey,
		roomId,
		rootUid,
	};
	const action = resolveThreadReplyScopeTransition(lastThreadScope, nextScope);
	lastThreadScope = nextScope;
	if (action.kind === "init" || action.kind === "noop") {
		return;
	}
	if (action.kind === "login-claim-or-restore") {
		untrack(() => {
			if (!active || !nextScope.rootUid) return;
			const nextKey =
				buildThreadScopeKey(
					nextScope.ownerKey,
					nextScope.roomId,
					nextScope.rootUid,
				) ?? "";
			activeDraftKey = nextKey;
			if (!nextKey) return;
			if (replyingTarget) {
				threadReplyTargetCache.set(nextKey, replyingTarget);
			} else {
				replyingTarget = threadReplyTargetCache.get(nextKey) ?? null;
			}
		});
		return;
	}
	if (action.kind === "login-reset-and-restore") {
		untrack(() => {
			replyingTarget = null;
			editingTarget = null;
			mobileActionTarget = null;
			if (active && nextScope.rootUid) {
				const nextKey =
					buildThreadScopeKey(
						nextScope.ownerKey,
						nextScope.roomId,
						nextScope.rootUid,
					) ?? "";
				activeDraftKey = nextKey;
				replyingTarget = nextKey
					? (threadReplyTargetCache.get(nextKey) ?? null)
					: null;
			} else {
				activeDraftKey = "";
			}
		});
		return;
	}
	untrack(() => {
		purgeOwnedEntriesFromMap(threadReplyTargetCache, action.prevOwnerKey);
		purgeAllOwnerScopedCaches(action.prevOwnerKey);
		replyingTarget = null;
		editingTarget = null;
		mobileActionTarget = null;
		if (
			action.kind === "switch-clear-and-restore" &&
			active &&
			nextScope.rootUid
		) {
			const nextKey =
				buildThreadScopeKey(
					nextScope.ownerKey,
					nextScope.roomId,
					nextScope.rootUid,
				) ?? "";
			activeDraftKey = nextKey;
			replyingTarget = nextKey
				? (threadReplyTargetCache.get(nextKey) ?? null)
				: null;
		} else {
			activeDraftKey = "";
		}
	});
});

const liveRootMessage = $derived.by<ChatMessageRecord | null>(() => {
	if (!rootUid) return null;
	const fromRoom = roomMessages.find(
		(m) => m.msgUid === rootUid || m.matrixEventId === rootUid,
	);
	return fromRoom ?? fetchedRoot ?? initialRootMessage ?? null;
});

const canonicalRootUid = $derived(liveRootMessage?.msgUid || rootUid || "");
const canonicalRootMatrixId = $derived(
	liveRootMessage?.matrixEventId ||
		(canonicalRootUid.startsWith("$") ? canonicalRootUid : ""),
);

const threadReplies = $derived.by<ChatMessageRecord[]>(() => {
	if (!canonicalRootUid) return [];
	const roomById = new Map<string, ChatMessageRecord>();
	for (const m of roomMessages) {
		roomById.set(m.msgUid, m);
	}
	const matchesRoot = (m: ChatMessageRecord) => {
		if (!m.threadRootUid) return false;
		return (
			m.threadRootUid === canonicalRootUid ||
			m.threadRootUid === rootUid ||
			Boolean(
				canonicalRootMatrixId && m.threadRootUid === canonicalRootMatrixId,
			)
		);
	};

	const merged = new Map<string, ChatMessageRecord>();
	const recalledIds = new Set(
		roomMessages.map((m) => m.recalledMsgUid).filter(Boolean),
	);
	for (const m of fetchedReplies) {
		if (recalledIds.has(m.msgUid)) continue;
		const liveVersion = roomById.get(m.msgUid);
		if (liveVersion) {
			merged.set(m.msgUid, liveVersion);
		} else {
			merged.set(m.msgUid, m);
		}
	}
	for (const m of roomMessages) {
		if (matchesRoot(m)) {
			merged.set(m.msgUid, m);
		}
	}

	return Array.from(merged.values()).sort(
		(a, b) => (a.createdAt || 0) - (b.createdAt || 0),
	);
});

$effect(() => {
	onSummaryChange?.(threadReplies.length);
});

$effect(() => {
	const list = listEl;
	const rootCard = rootCardEl;
	if (!active || !list || !rootCard || typeof IntersectionObserver === "undefined") {
		isRootOutOfView = false;
		return;
	}
	const observer = new IntersectionObserver(
		(entries) => {
			const entry = entries[0];
			if (!entry || !entry.rootBounds) return;
			isRootOutOfView =
				!entry.isIntersecting &&
				entry.boundingClientRect.bottom <= entry.rootBounds.top + 8;
		},
		{
			root: list,
			threshold: 0,
		},
	);
	observer.observe(rootCard);
	return () => observer.disconnect();
});

let highlightedMsgUid = $state("");
let highlightTimer: ReturnType<typeof setTimeout> | undefined;
let positionedTarget = "";
let cancelThreadScroll: (() => void) | undefined;

function snapThreadToBottom() {
	if (!listEl?.clientHeight) return;
	const { scrollHeight, clientHeight, scrollTop } = listEl;
	if (scrollHeight - clientHeight - scrollTop > 1) {
		threadProgrammaticScrollUntil = performance.now() + 140;
		listEl.scrollTop = scrollHeight;
	}
	const maxScroll = Math.max(0, listEl.scrollHeight - listEl.clientHeight);
	prevThreadScrollTop = Math.min(maxScroll, Math.max(0, listEl.scrollTop));
	lastThreadScrollHeight = listEl.scrollHeight;
	lastThreadClientHeight = listEl.clientHeight;
	isStickyAtBottom = true;
}

function handleThreadScroll() {
	if (!listEl) return;
	const sh = listEl.scrollHeight;
	const ch = listEl.clientHeight;
	const maxScroll = Math.max(0, sh - ch);
	const st = Math.min(maxScroll, Math.max(0, listEl.scrollTop));
	const gap = Math.max(0, maxScroll - st);

	const viewportHeightChanged =
		lastThreadClientHeight > 0 && ch !== lastThreadClientHeight;
	const layoutChanged =
		viewportHeightChanged ||
		(lastThreadScrollHeight > 0 && sh !== lastThreadScrollHeight);
	const movedUpward = st < prevThreadScrollTop - 0.5;
	const clampedByLayout =
		layoutChanged &&
		prevThreadScrollTop > maxScroll &&
		gap <= THREAD_BOTTOM_TOLERANCE;
	const isProgrammaticEcho =
		!isThreadUserTouching &&
		performance.now() < threadProgrammaticScrollUntil &&
		Math.abs(st - prevThreadScrollTop) <= 4;
	const isInspectorResizing = Boolean(
		listEl.closest("[data-chat-inspector-resizing]"),
	);

	lastThreadScrollHeight = sh;
	lastThreadClientHeight = ch;
	prevThreadScrollTop = st;

	if (isProgrammaticEcho) return;
	if (
		isStickyAtBottom &&
		!isThreadUserTouching &&
		(isInspectorResizing ||
			(layoutChanged && (!movedUpward || clampedByLayout)))
	) {
		if (viewportHeightChanged && !targetMessageUid) {
			snapThreadToBottom();
		}
		return;
	}

	isStickyAtBottom = gap <= THREAD_BOTTOM_TOLERANCE;
}

$effect(() => {
	if (!active || !listEl || !listContentEl) return;
	const syncBottomOnResize = () => {
		if (isStickyAtBottom && !targetMessageUid && !isThreadUserTouching) {
			snapThreadToBottom();
		}
	};
	if (typeof ResizeObserver === "undefined") return;
	const ro = new ResizeObserver(syncBottomOnResize);
	ro.observe(listEl);
	ro.observe(listContentEl);
	return () => ro.disconnect();
});

function jumpToThreadMessage(msgUid: string, smooth = false) {
	if (!listEl) return false;
	isStickyAtBottom = false;
	const list = listEl;
	const target = list.querySelector<HTMLElement>(
		`[data-msg-uid="${CSS.escape(msgUid)}"]`,
	);
	if (!target) return false;
	const rect = target.getBoundingClientRect();
	const container = list.getBoundingClientRect();
	const top = Math.max(
		0,
		Math.min(
			list.scrollHeight - list.clientHeight,
			list.scrollTop +
				rect.top +
				rect.height / 2 -
				(container.top + container.height / 2),
		),
	);
	const highlight = () => {
		highlightedMsgUid = msgUid;
		clearTimeout(highlightTimer);
		highlightTimer = setTimeout(() => {
			highlightedMsgUid = "";
		}, 3800);
	};
	cancelThreadScroll?.();
	if (
		smooth &&
		Math.abs(list.scrollTop - top) > 2 &&
		!window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		highlightedMsgUid = "";
		clearTimeout(highlightTimer);
		const finish = () => {
			cancelThreadScroll?.();
			if (Math.abs(list.scrollTop - top) <= 2) highlight();
		};
		const fallback = setTimeout(finish, 800);
		cancelThreadScroll = () => {
			list.removeEventListener("scrollend", finish);
			clearTimeout(fallback);
			cancelThreadScroll = undefined;
		};
		list.addEventListener("scrollend", finish);
		list.scrollTo({ top, behavior: "smooth" });
	} else {
		list.scrollTop = top;
		highlight();
	}
	return true;
}

function scrollToRootMessage() {
	if (!listEl) return;
	isStickyAtBottom = false;
	const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	listEl.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
}

function handleJumpToReply(msgUid: string) {
	const target = [liveRootMessage, ...threadReplies].find(
		(message) =>
			message?.msgUid === msgUid || message?.matrixEventId === msgUid,
	);
	if (!target || !jumpToThreadMessage(target.msgUid, true))
		onJumpToMessage?.(msgUid);
}

$effect(() => {
	if (!active) {
		positionedTarget = "";
		return;
	}
	const count = threadReplies.length;
	const shouldScrollToBottom = count > lastReplyCount;
	lastReplyCount = count;
	const target = targetMessageUid;
	if (!target) positionedTarget = "";
	if (target && target === positionedTarget) return;
	if (!target && !shouldScrollToBottom) return;
	let activeRun = true;
	void tick().then(() => {
		if (activeRun && listEl) {
			if (target) {
				if (jumpToThreadMessage(target, true)) positionedTarget = target;
			} else if (isStickyAtBottom || shouldScrollToBottom) {
				snapThreadToBottom();
			}
		}
	});
	return () => {
		activeRun = false;
	};
});

function syncThreadReadCursor() {
	if (!active || !rootUid || !isStickyAtBottom || loading) return;
	let latest: ChatMessageRecord | null = null;
	for (let i = threadReplies.length - 1; i >= 0; i--) {
		const m = threadReplies[i];
		if (
			m.kind === "user" &&
			!m.isRecalled &&
			m.status !== "recalled" &&
			m.status !== "deleted"
		) {
			latest = m;
			break;
		}
	}
	if (!latest?.msgUid) return;
	engine.markThreadRead(rootUid, latest.createdAt || Date.now(), latest.msgUid);
}

$effect(() => {
	if (!active || !rootUid || !isStickyAtBottom || loading) return;
	void threadReplies.length;
	syncThreadReadCursor();
});

onMount(() => {
	const handleFocusOrVisibility = () => {
		if (!document.hidden && document.hasFocus()) {
			syncThreadReadCursor();
		}
	};
	window.addEventListener("focus", handleFocusOrVisibility);
	document.addEventListener("visibilitychange", handleFocusOrVisibility);
	return () => {
		window.removeEventListener("focus", handleFocusOrVisibility);
		document.removeEventListener("visibilitychange", handleFocusOrVisibility);
	};
});

$effect(() => {
	if (!active) {
		clearTimeout(highlightTimer);
		highlightedMsgUid = "";
	}
	return () => {
		if (activeDraftKey) {
			threadReplyTargetCache.set(activeDraftKey, replyingTarget);
		}
		cancelThreadScroll?.();
		clearTimeout(highlightTimer);
	};
});

function handleStartReplyInThread(msg: ChatMessageRecord) {
	editingTarget = null;
	replyingTarget = msg;
	if (activeDraftKey) {
		threadReplyTargetCache.set(activeDraftKey, msg);
	}
	void tick().then(() => {
		composerRef?.focusInput(false);
	});
}

function handleMentionInThread(name: string, userKey?: string) {
	if (!currentUser) {
		onRequireAuth?.();
		return;
	}
	if (composerRef) {
		composerRef.insertMention(name, userKey);
		return;
	}
	onMention?.(name, userKey);
}

function handleStartEditInThread(msg: ChatMessageRecord) {
	replyingTarget = null;
	editingTarget = msg;
	composerRef?.setInputDraft(
		{
			content: msg.content,
			mentionEntities: msg.mentionEntities ?? [],
		},
		{ isEditingSeed: true },
	);
	composerRef?.focusInput(true);
}

function handleThreadDragEnter(e: DragEvent) {
	if (!e.dataTransfer?.types?.includes("Files")) return;
	e.preventDefault();
	e.stopPropagation();
	threadDragCounter += 1;
	isDraggingThreadFiles = true;
}

function handleThreadDragOver(e: DragEvent) {
	if (!e.dataTransfer?.types?.includes("Files")) return;
	e.preventDefault();
	e.stopPropagation();
	if (e.dataTransfer) {
		e.dataTransfer.dropEffect = "copy";
	}
	isDraggingThreadFiles = true;
}

function handleThreadDragLeave(e: DragEvent) {
	e.preventDefault();
	e.stopPropagation();
	threadDragCounter = Math.max(0, threadDragCounter - 1);
	if (threadDragCounter === 0) {
		isDraggingThreadFiles = false;
	}
}

function handleThreadDrop(e: DragEvent) {
	e.preventDefault();
	e.stopPropagation();
	threadDragCounter = 0;
	isDraggingThreadFiles = false;
	const files = Array.from(e.dataTransfer?.files || []);
	if (files.length === 0) return;
	const imageFiles = files.filter((f) => f.type.startsWith("image/"));
	const otherFiles = files.filter((f) => !f.type.startsWith("image/"));
	if (imageFiles.length > 0) void composerRef?.processImageFiles(imageFiles);
	if (otherFiles.length > 0) void composerRef?.processMediaFiles(otherFiles);
}

const serverNow = $derived(nowMs + clockOffsetMs);
const isAdmin = $derived(Boolean(currentUser?.isAdmin));
const rootPreviewText = $derived.by(() => {
	if (!liveRootMessage) return "";
	return formatChatReplyPreview(
		liveRootMessage.content,
		stickerMap,
		getChatAttachmentKind(liveRootMessage.attachments),
		false,
		getChatAttachmentLabel(liveRootMessage.attachments, stickerMap),
	);
});
</script>

<div
  class={variant === "panel" ? "chat-thread-panel-body" : "chat-thread-modal-body"}
  ondragenter={handleThreadDragEnter}
  ondragover={handleThreadDragOver}
  ondragleave={handleThreadDragLeave}
  ondrop={handleThreadDrop}
>
  {#if isDraggingThreadFiles}
    <div class="chat-drag-overlay" role="presentation">
      <div class="chat-drag-box">
        <div class="w-11 h-11 rounded-2xl bg-[var(--skin-accent)]/15 text-[var(--skin-accent)] flex items-center justify-center mb-2 animate-bounce">
          <svg class="w-5.5 h-5.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
        </div>
        <span class="text-sm font-bold text-[var(--deep-text)]">拖拽文件到此处添加到线程</span>
        <span class="text-xs text-[var(--chat-meta-color)] mt-1">支持图片、音视频与文件附件</span>
      </div>
    </div>
  {/if}

  <div class="relative flex-1 min-h-0 flex flex-col overflow-hidden">
    {#if isRootOutOfView && liveRootMessage}
      <button
        type="button"
        class="chat-thread-sticky-root"
        onclick={scrollToRootMessage}
      >
        <svg class="w-3.5 h-3.5 text-[var(--skin-accent)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span class="font-semibold text-[var(--skin-text)] shrink-0 truncate max-w-[7rem]">
          {liveRootMessage.name || "主题消息"}:
        </span>
        <span class="text-[var(--chat-meta-color)] truncate flex-1 text-left">
          {rootPreviewText || "查看主题原消息"}
        </span>
        <span class="text-[11px] font-medium text-[var(--skin-accent)] shrink-0">回顶部 ↑</span>
      </button>
    {/if}

    <div
      bind:this={listEl}
      data-chat-message-scroll
      class="chat-thread-scroll custom-scrollbar"
      data-chat-pinned-bottom={isStickyAtBottom ? "" : undefined}
      onscroll={handleThreadScroll}
      ontouchstart={() => {
        isThreadUserTouching = true;
      }}
      ontouchend={() => {
        isThreadUserTouching = false;
      }}
      ontouchcancel={() => {
        isThreadUserTouching = false;
      }}
    >
      <div bind:this={listContentEl} class="chat-thread-scroll-content">
      <!-- 原主题消息 -->
      {#if liveRootMessage}
        {@const rootIsSelf = isChatMessageFromCurrentUser(liveRootMessage, currentUser)}
        <div bind:this={rootCardEl} class="chat-thread-root-card">
          <div class="chat-thread-root-label">
            <svg class="w-3.5 h-3.5 text-[var(--primary)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>主题原消息</span>
          </div>
          <ChatMessage
            message={liveRootMessage}
            isSelf={rootIsSelf}
            isHighlighted={highlightedMsgUid === liveRootMessage.msgUid}
            onJumpToMessage={handleJumpToReply}
            isMentionedMe={isMentionedForUser(liveRootMessage, currentUser)}
            currentUserKey={currentUser?.userKey || ""}
            isAdmin={isAdmin}
            isInterconnectRoom={isInterconnectRoom}
            inThreadView={true}
            canRecall={Boolean(
              currentUser &&
                liveRootMessage.kind === "user" &&
                (isAdmin || (rootIsSelf && serverNow - liveRootMessage.createdAt <= RECALL_WINDOW_MS)),
            )}
            canEdit={Boolean(
              currentUser &&
                liveRootMessage.kind === "user" &&
                (isAdmin || (rootIsSelf && serverNow - liveRootMessage.createdAt <= 15 * 60 * 1000)),
            )}
            canDelete={Boolean(
              currentUser && liveRootMessage.kind === "user" && isAdmin && roomId !== "interconnect",
            )}
            stickerMap={stickerMap}
            stickerPacks={stickerPacks}
            chatServerUrl={chatServerUrl}
            interconnectSites={interconnectSites}
            userNameMap={userNameMap}
            userProfileMap={userProfileMap}
            readReceipts={readReceipts[liveRootMessage.msgUid] ?? EMPTY_RECEIPTS}
            musicState={liveRootMessage.content.includes(LX_MUSIC_SHARE_TAG) ? musicState : null}
            playlistAuth={playlistAuth}
            onEnqueueTrack={onEnqueueTrack}
            onRequireAuth={onRequireAuth}
            onFavoriteChanged={onFavoriteChanged}
            onNotify={onNotify}
            onRecall={onRecallMessage}
            onDelete={onDeleteMessage}
            onEdit={handleStartEditInThread}
            onReaction={onReaction}
            onVotePoll={onVotePoll}
            onEndPoll={onEndPoll}
            onOpenUserProfile={onOpenUserProfile}
            onMention={handleMentionInThread}
            onViewSource={onViewSource}
            onOpenMobileActions={handleOpenMobileActions}
          />
        </div>
      {:else if !loading}
        <div bind:this={rootCardEl} class="chat-thread-root-card text-xs text-[var(--chat-meta-color)] text-center py-3">
          原主题消息不在当前历史缓存中（Event: {rootUid}）
        </div>
      {/if}

      <!-- 分割线 -->
      <div class="chat-thread-divider" role="separator">
        <span class="chat-thread-divider-line"></span>
        <span class="chat-thread-divider-text">
          {#if loading && threadReplies.length === 0}
            加载线程回复中...
          {:else if threadReplies.length > 0}
            {threadReplies.length} 条线程回复
          {:else}
            暂无线程回复，发一条开启讨论吧
          {/if}
        </span>
        <span class="chat-thread-divider-line"></span>
      </div>

      {#if loadError}
        <div class="flex items-center justify-center gap-2 text-xs text-red-500 text-center py-2 px-3">
          <span>{loadError}</span>
          <button
            type="button"
            class="underline font-semibold cursor-pointer bg-transparent border-none text-current p-0"
            onclick={() => void loadThread(roomId, rootUid)}
          >
            重试
          </button>
        </div>
      {/if}

      <!-- 线程回复消息列表 -->
      <div class="flex flex-col gap-1">
        {#each threadReplies as reply, idx (reply.msgUid)}
          {@const prevReply = idx > 0 ? threadReplies[idx - 1] : undefined}
          {@const nextReply = idx + 1 < threadReplies.length ? threadReplies[idx + 1] : undefined}
          {@const replyIsSelf = isChatMessageFromCurrentUser(reply, currentUser)}
          {@const prevReplyIsSelf = prevReply ? isChatMessageFromCurrentUser(prevReply, currentUser) : false}
          {@const nextReplyIsSelf = nextReply ? isChatMessageFromCurrentUser(nextReply, currentUser) : false}
          {@const isGroupedReply = Boolean(
            prevReply &&
              replyIsSelf === prevReplyIsSelf &&
              isGroupedContinuationMessage(prevReply, reply),
          )}
          {@const hasNextGroupedReply = Boolean(
            nextReply &&
              replyIsSelf === nextReplyIsSelf &&
              isGroupedContinuationMessage(reply, nextReply),
          )}
          {@const canRecallReply = Boolean(
            currentUser &&
              reply.kind === "user" &&
              (isAdmin || (replyIsSelf && serverNow - reply.createdAt <= RECALL_WINDOW_MS)),
          )}
          {@const canEditReply = Boolean(
            currentUser &&
              reply.kind === "user" &&
              (isAdmin || (replyIsSelf && serverNow - reply.createdAt <= 15 * 60 * 1000)),
          )}
          {@const canDeleteReply = Boolean(
            currentUser && reply.kind === "user" && isAdmin && roomId !== "interconnect",
          )}
          <div class="chat-thread-msg-row">
            <ChatMessage
              message={reply}
              isSelf={replyIsSelf}
              grouped={isGroupedReply}
              hasNextInGroup={hasNextGroupedReply}
              showTime={!hasNextGroupedReply}
              isHighlighted={highlightedMsgUid === reply.msgUid}
              onJumpToMessage={handleJumpToReply}
              isMentionedMe={isMentionedForUser(reply, currentUser)}
              currentUserKey={currentUser?.userKey || ""}
              isAdmin={isAdmin}
              isInterconnectRoom={isInterconnectRoom}
              inThreadView={true}
              canRecall={canRecallReply}
              canEdit={canEditReply}
              canDelete={canDeleteReply}
              stickerMap={stickerMap}
              stickerPacks={stickerPacks}
              chatServerUrl={chatServerUrl}
              interconnectSites={interconnectSites}
              userNameMap={userNameMap}
              userProfileMap={userProfileMap}
              readReceipts={readReceipts[reply.msgUid] ?? EMPTY_RECEIPTS}
              musicState={reply.content.includes(LX_MUSIC_SHARE_TAG) ? musicState : null}
              playlistAuth={playlistAuth}
              onEnqueueTrack={onEnqueueTrack}
              onRequireAuth={onRequireAuth}
              onFavoriteChanged={onFavoriteChanged}
              onNotify={onNotify}
              onRecall={onRecallMessage}
              onDelete={onDeleteMessage}
              onReply={reply.kind === "user" ? handleStartReplyInThread : undefined}
              onEdit={handleStartEditInThread}
              onReaction={onReaction}
              onVotePoll={onVotePoll}
              onEndPoll={onEndPoll}
              onOpenUserProfile={onOpenUserProfile}
              onMention={handleMentionInThread}
              onViewSource={onViewSource}
              onOpenMobileActions={handleOpenMobileActions}
            />
          </div>
        {/each}
      </div>
      </div>
    </div>
  </div>

  <ChatComposer
    bind:this={composerRef}
    mergedMentionCandidates={mentionCandidates}
    replyingTo={replyingTarget}
    editingMessage={editingTarget}
    threadRootUid={canonicalRootUid}
    threadRoomId={roomId}
    onClearReply={() => {
      replyingTarget = null;
      if (activeDraftKey) {
        threadReplyTargetCache.set(activeDraftKey, null);
      }
    }}
    onClearEdit={() => {
      editingTarget = null;
    }}
    onDidSend={() => {
      if (activeDraftKey) {
        if (replyingTarget) {
          threadReplyTargetCache.set(activeDraftKey, replyingTarget);
        } else {
          threadReplyTargetCache.delete(activeDraftKey);
        }
      }
      isStickyAtBottom = true;
      void tick().then(() => {
        snapThreadToBottom();
      });
    }}
  />

  <ChatWindowOverlays
    isDraggingFiles={false}
    onCenterWallpaperDrop={() => {}}
    {mobileActionTarget}
    inThreadView={true}
    onCloseMobileActions={() => {
      mobileActionTarget = null;
    }}
    onStartReply={handleStartReplyInThread}
    onStartEdit={handleStartEditInThread}
    onViewSource={(msg) => onViewSource?.(msg)}
  />
</div>
