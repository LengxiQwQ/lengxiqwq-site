<script lang="ts">
import { flushSync, onMount, tick } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import ChatAvatar from "../ChatAvatar.svelte";
import ChatMessage from "../ChatMessage.svelte";
import ChatTooltip from "../ChatTooltip.svelte";
import { isMusicNoticeMessage } from "../chatAppearance";
import {
	type ChatImageDimensions,
	type ChatImageResizeDetail,
	chatImageLayout,
	getChatImageDimensions,
} from "../chatImageLayout";
import { setChatLightboxSourceProvider } from "../chatLightbox";
import {
	getChatMarkdownLayout,
	getChatMessageAttachments,
} from "../chatMarkdown";
import { groupRoomActivity, summarizeRoomActivity } from "../chatRoomActivity";
import { LX_MUSIC_SHARE_TAG } from "../chatShareProtocol";
import {
	type ChatMessageRecord,
	type ChatReadReceipt,
	type ChatThreadSummary,
	type ChatUserDetailSeed,
	RECENT_CHAT_WINDOW_MS,
} from "../chatTypes";
import {
	formatChatMessageTime,
	isChatMessageFromCurrentUser,
	isGroupedContinuationMessage,
	isMentionedForUser,
	sanitizeChatUrl,
} from "../services/format";
import { useChat } from "../stores/chatContext.svelte";
import {
	formatUnreadTime,
	isReplyToUser,
	type MobileActionTarget,
	readLastSeenAt,
} from "./windowHelpers";

interface Props {
	chatHeaderStackHeight: number;
	liveThreadSummaryMap: Map<string, ChatThreadSummary>;
	loadedMainRootIds: Set<string>;
	userProfileMap: Map<string, ChatUserDetailSeed>;
	userNameMap: Map<string, string>;
	nowMs: number;
	unreadMentionUids: string[];
	locatingUid: string;
	onSyncNow: () => void;
	onStartReply: (msg: ChatMessageRecord) => void;
	onStartEdit: (msg: ChatMessageRecord) => void;
	onOpenThread: (msg: ChatMessageRecord) => void;
	onOpenThreadByUid: (
		rootUid: string,
		knownRoot?: ChatMessageRecord | null,
	) => void;
	onOpenThreadWithJump: (
		rootUid: string,
		rootMsg: ChatMessageRecord | null,
		jumpUid: string,
	) => void;
	onViewSource: (msg: ChatMessageRecord) => void;
	onOpenMobileActions: (
		message: ChatMessageRecord,
		meta: Omit<MobileActionTarget, "message">,
	) => void;
	onCloseHeaderMenus: () => void;
}

let {
	chatHeaderStackHeight,
	liveThreadSummaryMap,
	loadedMainRootIds,
	userProfileMap,
	userNameMap,
	nowMs,
	unreadMentionUids = $bindable(),
	locatingUid = $bindable(""),
	onSyncNow,
	onStartReply,
	onStartEdit,
	onOpenThread,
	onOpenThreadByUid,
	onOpenThreadWithJump,
	onViewSource,
	onOpenMobileActions,
	onCloseHeaderMenus,
}: Props = $props();

const { config, session, room, music, engine } = useChat();

const RECALL_WINDOW_MS = 5 * 60_000;
const BOTTOM_SCROLL_TOLERANCE = 32;
const EMPTY_READ_RECEIPTS: ChatReadReceipt[] = [];
const READ_FOCUS_SETTLE_MS = 800;
const UNREAD_JUMP_BAR_MIN_COUNT = 5;
const UNREAD_DIVIDER_MIN_OVERFLOW_RATIO = 0.2;

const hasTouchPointer =
	typeof window !== "undefined" &&
	typeof window.matchMedia === "function" &&
	window.matchMedia("(any-pointer: coarse)").matches;
// 触屏优先保留已加载的消息行，减少惯性滚动中的 DOM 换窗。
const VIRTUAL_ENABLE_THRESHOLD = hasTouchPointer ? 240 : 100;
const VIRTUAL_DISABLE_THRESHOLD = hasTouchPointer ? 180 : 80;
const WINDOW_TARGET_COUNT = 72;
const WINDOW_HALF_COUNT = 36;
const WINDOW_MAX_COUNT = 96;
const EDGE_IMMEDIATE_BUFFER_PX = 600;
const EDGE_IDLE_BUFFER_PX = 1050;
const SCROLL_SETTLE_DELAY_MS = hasTouchPointer ? 300 : 220;
const EDGE_CHECK_STEP_PX = 96;
const MAX_MEASURED_HEIGHTS = 4000;

type LiveUnreadAnchor = {
	firstUid: string;
	firstAt: number;
	awayWaveActive: boolean;
};

let unreadBarDismissed = $state(false);
let sessionDividerDismissed = $state(false);
let liveUnreadAnchor = $state.raw<LiveUnreadAnchor | null>(null);
let isLocatingTargetMessage = $state(false);
let timelineJump = $state.raw<{ uid?: string } | null>(null);
const isJumpingToUnread = $derived(timelineJump !== null && !timelineJump.uid);
let isUnreadDividerInView = $state(false);
let hasVisitedUnreadDivider = $state(false);
let highlightUnreadDivider = $state(false);
let revealedUnreadDividerUid = $state("");
let showScrollBottomBtn = $state(false);
let newMessagesWhileScrolled = $state(0);
let alertBannerUid = $state<string | null>(null);
let highlightedMsgUid = $state("");

let messageContainer: HTMLDivElement | null = $state(null);
let messageContentEl: HTMLDivElement | null = $state(null);
let topSentinelEl: HTMLDivElement | null = $state(null);
let windowTopMarkerEl: HTMLDivElement | null = $state(null);
let windowBottomMarkerEl: HTMLDivElement | null = $state(null);

let isStickyAtBottom = $state(true);
let nearHistoryTop = $state(false);
let reachedBottomByUser = $state(false);
let virtualEnabled = $state(false);
let windowStart = $state(0);
let windowEnd = $state(0);
let estimatedImageWidth = $state(224);
let rootFontSize = $state(16);
let syncTimelineConstraints: (() => void) | null = null;

const measuredMsgHeights = new Map<string, number>();
const expandedActivity = new SvelteSet<string>();

let initializedRoom = "";
let hydratedRoomKey = "";
let hasInitialBottomScrolledForRoom = false;
let seenMessageUids = new Set<string>();
let alertAutoHideTimer: number | null = null;
let highlightClearTimer: number | null = null;
let unreadHighlightTimer: number | null = null;
let suppressStickyScrollUntil = 0;
let lastScrollHeight = 0;
let lastClientHeight = 0;
let prevObservedScrollTop = 0;
let programmaticScrollUntil = 0;
let isUserTouching = false;
let touchMinY = 0;
let isSmoothScrolling = false;
let isShiftingWindow = false;
let lastTouchReturnAt = 0;
let scrollEndTimer: number | null = null;
let isActivelyScrolling = false;
let scrollDeviation = 0;
let lastEdgeCheckScrollTop = -1;
let prevVisibleCount = 0;
let checkingHistoryAfterScroll = false;
let maxKnownCreatedAt = 0;
let jumpSeq = 0;
let lastWrittenSeenMsgKey = "";
let paneFocusedSince = 0;
let readSettleTimer: number | null = null;
let historyScrollAnchor: {
	anchorUid: string;
	anchorOffsetInViewport: number | null;
	prevScrollHeight: number;
	prevScrollTop: number;
	manualClick: boolean;
} | null = null;

$effect(() => {
	locatingUid = timelineJump?.uid ?? "";
});

const isInterconnectRoom = $derived(room.currentRoom === "interconnect");
const isCurrentUserAdmin = $derived(Boolean(session.currentUser?.isAdmin));
const serverNowMs = $derived(nowMs + music.clockOffsetMs);
const pinnedUidSet = $derived(new Set(room.pinnedUids));
const followsLayoutAtBottom = $derived(
	isStickyAtBottom && !session.targetMessageUid && !timelineJump,
);

function handleMsgRecall(uid: string) {
	engine.recallMessage(uid);
}
function handleMsgDelete(uid: string) {
	engine.deleteMessage(uid);
}
function handleMsgPin(uid: string, unpin?: boolean) {
	engine.pinMessage(uid, unpin);
}
function handleMsgReaction(uid: string, key: string) {
	engine.toggleReaction(uid, key);
}
function handleMsgVotePoll(pollUid: string, answerId: string) {
	engine.votePoll(pollUid, answerId);
}
function handleMsgEnqueueTrack(
	track: Parameters<typeof engine.enqueueTrack>[0],
	anchor?: HTMLElement,
) {
	return engine.enqueueTrack(track, anchor);
}
function handleMsgRequireAuth() {
	session.openAuthModal();
}
function handleMsgFavoriteChanged() {
	music.bumpPlaylistRefresh();
}
function handleMsgNotify(msg: string, tone?: "default" | "error" | "success") {
	session.showNotice(msg, tone);
}
function handleMsgEndPoll(pollUid: string) {
	engine.endPoll(pollUid);
}
function handleMsgJumpToMessage(uid: string) {
	void jumpToMessage(uid, true);
}
function handleMsgOpenUserProfile(seed: ChatUserDetailSeed) {
	engine.openUserProfile(seed);
}
function handleMsgMention(name: string, userKey?: string) {
	engine.mentionUser(name, userKey);
}
function handleMsgOpenThreadByUid(uid: string) {
	onOpenThreadByUid(uid);
}

const skipVoteBanner = $derived.by(() => {
	const current = music.musicState?.current ?? null;
	const voteCount = music.musicState?.voteCount ?? 0;
	const voteThreshold = music.musicState?.voteThreshold ?? 2;
	if (!current || voteCount <= 0) return null;

	const names = (music.musicState?.skipVoteNames ?? []).filter(Boolean);
	const voterLabel =
		names.length === 0
			? "房友"
			: names.length <= 2
				? names.join("、")
				: `${names.slice(0, 2).join("、")} 等`;
	const hasVotedSkip = Boolean(
		session.currentUser &&
			current.skipVotes.includes(session.currentUser.userKey),
	);
	const canDirectSkip = Boolean(
		session.currentUser && music.mobilePlaybackStatus?.canDirectSkip,
	);

	return {
		voterLabel,
		title: current.track.title,
		voteCount,
		voteThreshold,
		canDirectSkip,
		hasVotedSkip,
	};
});

const queueVoteBanners = $derived.by(() => {
	const queue = music.musicState?.queue ?? [];
	const items = queue.filter((item) => (item.playVotes?.length ?? 0) > 0);
	if (items.length === 0) return [];

	const voteThreshold = music.musicState?.voteThreshold ?? 2;
	const nameMap = new Map<string, string>();
	for (const m of room.onlineMembers) {
		if (m.userKey && m.name) nameMap.set(m.userKey, m.name);
	}
	for (const m of room.roomOnlineMembers) {
		if (m.userKey && m.name) nameMap.set(m.userKey, m.name);
	}
	for (const m of room.observers) {
		if (m.userKey && m.name) nameMap.set(m.userKey, m.name);
	}
	if (session.currentUser?.userKey && session.currentUser?.name) {
		nameMap.set(session.currentUser.userKey, session.currentUser.name);
	}

	return items.map((item) => {
		const votes = item.playVotes ?? [];
		const names = votes
			.map((key) => nameMap.get(key))
			.filter((n): n is string => Boolean(n));
		const voterLabel =
			names.length === 0
				? "房友"
				: names.length <= 2
					? names.join("、")
					: `${names.slice(0, 2).join("、")} 等`;
		const hasVoted = Boolean(
			session.currentUser && votes.includes(session.currentUser.userKey),
		);
		return {
			uid: item.uid,
			voterLabel,
			title: item.track.title,
			voteCount: votes.length,
			voteThreshold,
			hasVoted,
		};
	});
});

function isChatPaneVisible(): boolean {
	if (!session.isChatPaneActive) return false;
	if (typeof document === "undefined" || typeof window === "undefined") {
		return false;
	}
	if (document.hidden || document.visibilityState !== "visible") return false;
	return !document.querySelector(".fancybox__container, .chat-modal-backdrop");
}

function isChatPaneFocused(): boolean {
	return (
		session.isEffectiveFocused &&
		isChatPaneVisible() &&
		(typeof document.hasFocus !== "function" || document.hasFocus())
	);
}

// 手机键盘或空闲状态可能使页面失焦。跟随可见列表，已读仍要求焦点。
function canFollowVisiblePane(): boolean {
	return session.isMobileLayout ? isChatPaneVisible() : isChatPaneFocused();
}

function isMentionedToMe(msg: ChatMessageRecord): boolean {
	return isMentionedForUser(msg, session.currentUser);
}

function isReplyToMe(msg: ChatMessageRecord): boolean {
	return isReplyToUser(msg, session.currentUser);
}

function isDirectToMe(msg: ChatMessageRecord): boolean {
	return isMentionedToMe(msg) || isReplyToMe(msg);
}

const ungroupedMessages = $derived.by(() =>
	room.baseFilteredMessages.filter((msg) => {
		if (!msg.threadRootUid) return true;
		return !loadedMainRootIds.has(msg.threadRootUid);
	}),
);

const activityTimeline = $derived(groupRoomActivity(ungroupedMessages));
const visibleMessages = $derived(activityTimeline.rows);
const activitySummaryMap = $derived.by(() => {
	const map = new Map<string, ReturnType<typeof summarizeRoomActivity>>();
	for (const [uid, events] of activityTimeline.groups) {
		if (events.length > 1) {
			map.set(uid, summarizeRoomActivity(events));
		}
	}
	return map;
});

function toggleRoomActivity(events: ChatMessageRecord[], open: boolean) {
	measuredMsgHeights.delete(events[0].msgUid);
	if (open) expandedActivity.add(events[0].msgUid);
	else for (const event of events) expandedActivity.delete(event.msgUid);
}

function getThreadSummaryForMessage(
	msg: ChatMessageRecord,
): ChatThreadSummary | null {
	if (msg.threadRootUid) return null;
	return (
		liveThreadSummaryMap.get(msg.msgUid) ??
		(msg.matrixEventId ? liveThreadSummaryMap.get(msg.matrixEventId) : null) ??
		msg.threadSummary ??
		null
	);
}

function estimateImageHeight(
	url: string,
	metadata?: Partial<ChatImageDimensions>,
): number {
	const { ratio, intrinsicWidth, maxWidthRem } = chatImageLayout(
		getChatImageDimensions(url, metadata),
	);
	const width = Math.min(
		intrinsicWidth,
		maxWidthRem * rootFontSize,
		estimatedImageWidth,
	);
	return width / ratio + 2;
}

function estimateRowHeight(msg: ChatMessageRecord): number {
	if (msg.kind === "system") {
		const events = activityTimeline.groups.get(msg.msgUid);
		const details = events?.some((event) => expandedActivity.has(event.msgUid))
			? events.length * 40
			: 0;
		return 46 + details + (hasHistoryDivider(msg.msgUid) ? 34 : 0);
	}
	const isGrouped = groupedState.continuations.has(msg.msgUid);
	const hidesTime = groupedState.hasNextInGroup.has(msg.msgUid);
	let h = (isGrouped ? 50 : 76) - (hidesTime ? 18 : 0);
	if (hasHistoryDivider(msg.msgUid)) h += 34;
	if (msg.replyTo) h += 44;
	const { imageUrls, textLength } = getChatMarkdownLayout(
		msg.content,
		room.stickerMap,
	);
	if (textLength > 160) h += 84;
	else if (textLength > 70) h += 40;
	for (const url of imageUrls) {
		h += estimateImageHeight(url, msg.inlineImageDimensions?.[url]);
		h += 0.5 * rootFontSize;
	}
	const attachments = getChatMessageAttachments(msg, room.stickerMap);
	for (const att of attachments) {
		if (att.type === "image" && !att.isSticker) {
			h += estimateImageHeight(att.url, att);
		} else if (att.type === "image") {
			h += 120;
		} else if (att.type === "video") {
			h += 180;
		} else {
			h += 44;
		}
	}
	if (attachments.length > 0) {
		const gaps =
			attachments.length -
			1 +
			Number(Boolean(msg.replyTo || msg.content.trim()));
		h += gaps * 0.5 * rootFontSize;
	}
	if (msg.poll) h += 140;
	if (msg.reactions && Object.keys(msg.reactions).length > 0) h += 32;
	if (msg.threadSummary && msg.threadSummary.count > 0) h += 38;
	return h;
}

function getRowSlotHeight(msg: ChatMessageRecord): number {
	return measuredMsgHeights.get(msg.msgUid) ?? estimateRowHeight(msg);
}

function recordRowHeight(uid: string, h: number) {
	if (h <= 0) return;
	if (
		measuredMsgHeights.size >= MAX_MEASURED_HEIGHTS &&
		!measuredMsgHeights.has(uid)
	) {
		const oldestUid = measuredMsgHeights.keys().next().value;
		if (oldestUid !== undefined) measuredMsgHeights.delete(oldestUid);
	}
	measuredMsgHeights.set(uid, h);
}

function measureMountedRows() {
	if (!messageContainer) return;
	const rows =
		messageContainer.querySelectorAll<HTMLElement>("[data-vrow-uid]");
	for (const row of rows) {
		const uid = row.dataset.vrowUid;
		if (!uid) continue;
		const h = row.getBoundingClientRect().height;
		if (h > 0) recordRowHeight(uid, h);
	}
}

const renderedWindow = $derived.by(() => {
	const list = visibleMessages;
	const len = list.length;
	if (!virtualEnabled || len === 0) {
		return {
			start: 0,
			end: len,
			topSpacerPx: 0,
			bottomSpacerPx: 0,
		};
	}
	const start = Math.max(0, Math.min(windowStart, len));
	const end = Math.max(start, Math.min(windowEnd, len));
	let topSpacerPx = 0;
	for (let i = 0; i < start; i++) {
		topSpacerPx += getRowSlotHeight(list[i]);
	}
	let bottomSpacerPx = 0;
	for (let i = end; i < len; i++) {
		bottomSpacerPx += getRowSlotHeight(list[i]);
	}
	return {
		start,
		end,
		topSpacerPx: Math.round(topSpacerPx),
		bottomSpacerPx: Math.round(bottomSpacerPx),
	};
});

const renderedMessages = $derived(
	visibleMessages.slice(renderedWindow.start, renderedWindow.end),
);

function clearScrollEndTimer() {
	if (scrollEndTimer !== null) {
		window.clearTimeout(scrollEndTimer);
		scrollEndTimer = null;
	}
}

function applyStageTransform(px: number) {
	scrollDeviation = Math.abs(px) < 0.25 ? 0 : px;
	if (messageContentEl) {
		messageContentEl.style.transform =
			scrollDeviation !== 0 ? `translate3d(0, ${scrollDeviation}px, 0)` : "";
	}
}

function commitScrollDeviation() {
	if (scrollDeviation === 0 || !messageContainer) return;
	const offset = scrollDeviation;
	applyStageTransform(0);
	setScrollTopProgrammatically(messageContainer.scrollTop - offset);
}

function maybeTriggerAutoLoadOlderHistory() {
	if (
		!messageContainer ||
		!room.hasMoreHistory ||
		room.isLoadingHistory ||
		!hasInitialBottomScrolledForRoom ||
		!canFollowVisiblePane() ||
		timelineJump ||
		followsLayoutAtBottom ||
		isShiftingWindow ||
		renderedWindow.start !== 0
	) {
		return;
	}
	const visualScrollTop = Math.max(
		0,
		messageContainer.scrollTop - scrollDeviation,
	);
	// 快速上翻时提前请求，滑动和惯性滚动都不必等到停下。
	const preloadDistance = Math.max(600, messageContainer.clientHeight * 1.5);
	if (visualScrollTop > preloadDistance) return;
	void triggerAutoLoadOlderHistory();
}

function handleScrollSettled() {
	clearScrollEndTimer();
	if (isUserTouching || isSmoothScrolling || isShiftingWindow) {
		if (!isUserTouching) {
			scheduleScrollSettled();
		}
		return;
	}
	isActivelyScrolling = false;
	commitScrollDeviation();
	if (followsLayoutAtBottom) {
		snapScrollToBottom();
	} else if (
		!timelineJump &&
		!session.targetMessageUid &&
		canFollowVisiblePane() &&
		renderedWindow.end >= visibleMessages.length &&
		getScrollGap() <= BOTTOM_SCROLL_TOLERANCE
	) {
		suppressStickyScrollUntil = 0;
		reachedBottomByUser = true;
		snapScrollToBottom();
	}
	lastEdgeCheckScrollTop = -1;
	checkVirtualWindowEdges(false);
	maybeTriggerAutoLoadOlderHistory();
	if (checkingHistoryAfterScroll) {
		checkingHistoryAfterScroll = room.isLoadingHistory;
		const scrollRoom = room.currentRoom;
		void tick().then(() => {
			if (room.currentRoom === scrollRoom) updateHistoryAfterManualScroll();
		});
	}
}

function scheduleScrollSettled() {
	clearScrollEndTimer();
	scrollEndTimer = window.setTimeout(
		handleScrollSettled,
		SCROLL_SETTLE_DELAY_MS,
	);
}

type ReadingPlace = {
	roomId: string;
	userKey: string;
	uid: string;
	createdAt: number;
	offset: number;
};

const readingPlaceKey = "chat:reading-place";

function captureReadingPlace(): ReadingPlace | null {
	if (!messageContainer || isStickyAtBottom || session.targetMessageUid ||
		initializedRoom !== room.currentRoom || !hasInitialBottomScrolledForRoom) return null;
	const anchor = findVisibleViewportAnchor(renderedWindow.start, renderedWindow.end);
	if (!anchor) return null;
	const message = visibleMessages.find((m) => m.msgUid === anchor.uid);
	if (!message) return null;
	return {
		roomId: room.currentRoom,
		userKey: session.currentUser?.userKey || "",
		uid: anchor.uid,
		createdAt: message.createdAt,
		offset: anchor.contentTop - messageContainer.scrollTop,
	};
}

// 仅供页面被回收后重建使用，不保存消息正文。
function saveReadingPlace() {
	if (!session.isMobileLayout || !hasInitialBottomScrolledForRoom) return;
	const place = captureReadingPlace();
	try {
		if (place) sessionStorage.setItem(readingPlaceKey, JSON.stringify(place));
		else if (isStickyAtBottom) sessionStorage.removeItem(readingPlaceKey);
	} catch { /* 存储不可用时仍能在同页恢复 */ }
}

function takeReadingPlace(): ReadingPlace | null {
	let place: ReadingPlace | null;
	try {
		const raw = sessionStorage.getItem(readingPlaceKey);
		if (!raw) return null;
		sessionStorage.removeItem(readingPlaceKey);
		place = JSON.parse(raw);
	} catch { return null; }
	if (!place || place.roomId !== room.currentRoom ||
		place.userKey !== (session.currentUser?.userKey || "") ||
		!place.uid || !Number.isFinite(place.offset) || !(place.createdAt > 0)) return null;
	return place;
}

async function restoreReadingPlace(place: ReadingPlace) {
	cancelProgrammaticScroll();
	const seq = jumpSeq;
	const init = room.roomInitSeq;
	const request = { uid: place.uid };
	timelineJump = request;
	isStickyAtBottom = false;
	historyScrollAnchor = null;
	clearScrollEndTimer();
	isActivelyScrolling = false;
	applyStageTransform(0);
	const current = () => seq === jumpSeq && timelineJump === request &&
		room.roomInitSeq === init && room.currentRoom === place.roomId &&
		room.isRoomReady && !session.targetMessageUid;
	try {
		await tick();
		if (!current()) return;
		// 只补到离开时的时间点，避免消息已删除时一直翻到建房。
		if (room.hasMoreHistory && room.messages[0]?.createdAt > place.createdAt) {
			await engine.loadHistoryForJump({ since: place.createdAt }, current);
			await tick();
			if (!current()) return;
		}
		const uid = activityTimeline.rowByEvent.get(place.uid) ?? place.uid;
		let index = visibleMessages.findIndex((m) => m.msgUid === uid);
		if (index < 0) index = visibleMessages.findIndex((m) => m.createdAt >= place.createdAt);
		if (index < 0) return;
		const rowUid = visibleMessages[index].msgUid;
		ensureTargetIndexInWindow(index);
		await tick();
		if (!current() || !messageContainer) return;
		measureMountedRows();
		const row = messageContainer.querySelector<HTMLElement>(
			`[data-vrow-uid="${CSS.escape(rowUid)}"]`,
		);
		if (!row) return;
		const top = row.getBoundingClientRect().top - messageContainer.getBoundingClientRect().top;
		setScrollTopProgrammatically(messageContainer.scrollTop + top - place.offset);
		showScrollBottomBtn = getScrollGap() > 180;
	} finally {
		if (timelineJump === request) timelineJump = null;
	}
}

function findVisibleViewportAnchor(
	nextStart: number,
	nextEnd: number,
): { uid: string; contentTop: number } | null {
	if (!messageContainer) return null;
	const cRect = messageContainer.getBoundingClientRect();
	const scrollTop = messageContainer.scrollTop;
	const viewCenterY = cRect.top + cRect.height / 2;
	const rows =
		messageContainer.querySelectorAll<HTMLElement>("[data-vrow-uid]");
	const allowedUids = new Set<string>();
	for (let i = nextStart; i < nextEnd; i++) {
		const msg = visibleMessages[i];
		if (msg) allowedUids.add(msg.msgUid);
	}
	let best: { uid: string; contentTop: number; dist: number } | null = null;
	for (const row of rows) {
		const uid = row.dataset.vrowUid;
		if (!uid || !allowedUids.has(uid)) continue;
		const rect = row.getBoundingClientRect();
		if (rect.bottom < cRect.top || rect.top > cRect.bottom) continue;
		const dist = Math.abs(rect.top + rect.height / 2 - viewCenterY);
		if (!best || dist < best.dist) {
			best = { uid, contentTop: rect.top - cRect.top + scrollTop, dist };
		}
	}
	return best ? { uid: best.uid, contentTop: best.contentTop } : null;
}

function compensateLayoutDrift(drift: number) {
	if (!messageContainer || Math.abs(drift) <= 0.5) return;
	if (isActivelyScrolling || isUserTouching) {
		applyStageTransform(scrollDeviation - drift);
		scheduleScrollSettled();
		return;
	}
	const pendingOffset = scrollDeviation;
	if (pendingOffset !== 0) applyStageTransform(0);
	setScrollTopProgrammatically(
		messageContainer.scrollTop - pendingOffset + drift,
	);
}

async function shiftWindowWithAnchor(
	nextStart: number,
	nextEnd: number,
	enableVirtual = virtualEnabled,
) {
	if (!messageContainer || isShiftingWindow) return;
	const len = visibleMessages.length;
	const clampedStart = Math.max(0, Math.min(nextStart, len));
	const clampedEnd = Math.max(clampedStart, Math.min(nextEnd, len));
	if (
		enableVirtual === virtualEnabled &&
		clampedStart === windowStart &&
		clampedEnd === windowEnd
	) {
		return;
	}

	isShiftingWindow = true;
	try {
		measureMountedRows();
		const anchor = findVisibleViewportAnchor(clampedStart, clampedEnd);
		virtualEnabled = enableVirtual;
		windowStart = clampedStart;
		windowEnd = clampedEnd;
		await tick();
		if (!messageContainer) return;
		measureMountedRows();
		if (anchor) {
			const el = messageContainer.querySelector<HTMLElement>(
				`[data-vrow-uid="${CSS.escape(anchor.uid)}"]`,
			);
			if (el) {
				const cRect = messageContainer.getBoundingClientRect();
				const nextContentTop =
					el.getBoundingClientRect().top -
					cRect.top +
					messageContainer.scrollTop;
				compensateLayoutDrift(nextContentTop - anchor.contentTop);
			}
		}
	} finally {
		isShiftingWindow = false;
	}
	if (clampedStart === 0) {
		maybeTriggerAutoLoadOlderHistory();
	}
}

function computeTargetWindowAroundViewport(): {
	start: number;
	end: number;
} | null {
	if (!messageContainer) return null;
	const list = visibleMessages;
	const len = list.length;
	if (len === 0) return null;

	const cRect = messageContainer.getBoundingClientRect();
	const viewCenterY = cRect.top + cRect.height / 2;
	const rows =
		messageContainer.querySelectorAll<HTMLElement>("[data-vrow-uid]");
	let centerUid = "";
	let minDist = Number.POSITIVE_INFINITY;
	for (const row of rows) {
		const rect = row.getBoundingClientRect();
		if (rect.bottom < cRect.top - 120 || rect.top > cRect.bottom + 120) {
			continue;
		}
		const dist = Math.abs(rect.top + rect.height / 2 - viewCenterY);
		if (dist < minDist) {
			minDist = dist;
			centerUid = row.dataset.vrowUid || "";
		}
	}

	let centerIdx = centerUid
		? list.findIndex((m) => m.msgUid === centerUid)
		: -1;

	if (centerIdx < 0) {
		const targetY =
			Math.max(0, messageContainer.scrollTop - scrollDeviation) +
			messageContainer.clientHeight / 2;
		let acc = 0;
		centerIdx = len - 1;
		for (let i = 0; i < len; i++) {
			acc += getRowSlotHeight(list[i]);
			if (acc >= targetY) {
				centerIdx = i;
				break;
			}
		}
	}

	let nextStart = Math.max(0, centerIdx - WINDOW_HALF_COUNT);
	const nextEnd = Math.min(len, nextStart + WINDOW_TARGET_COUNT);
	if (nextEnd === len) {
		nextStart = Math.max(0, len - WINDOW_TARGET_COUNT);
	}
	return { start: nextStart, end: nextEnd };
}

function checkVirtualWindowEdges(duringActiveScroll = true) {
	if (
		!virtualEnabled ||
		!messageContainer ||
		isShiftingWindow ||
		isSmoothScrolling
	) {
		return;
	}
	const len = visibleMessages.length;
	const curStart = renderedWindow.start;
	const curEnd = renderedWindow.end;
	const canExtendTop = curStart > 0;
	const canExtendBottom = curEnd < len;
	if (!canExtendTop && !canExtendBottom) {
		return;
	}

	if (!windowTopMarkerEl || !windowBottomMarkerEl) return;

	const cRect = messageContainer.getBoundingClientRect();
	const topBufferPx = cRect.top - windowTopMarkerEl.getBoundingClientRect().top;
	const bottomBufferPx =
		windowBottomMarkerEl.getBoundingClientRect().bottom - cRect.bottom;

	const threshold = duringActiveScroll
		? EDGE_IMMEDIATE_BUFFER_PX
		: EDGE_IDLE_BUFFER_PX;
	const needTop = canExtendTop && topBufferPx < threshold;
	const needBottom = canExtendBottom && bottomBufferPx < threshold;
	const trimTouchWindow =
		hasTouchPointer &&
		!duringActiveScroll &&
		curEnd - curStart > WINDOW_MAX_COUNT;
	if (needTop || needBottom || trimTouchWindow) {
		const target = computeTargetWindowAroundViewport();
		if (target) {
			const keepMounted =
				hasTouchPointer && (isActivelyScrolling || isUserTouching);
			const start = keepMounted
				? Math.min(curStart, target.start)
				: target.start;
			const end = keepMounted ? Math.max(curEnd, target.end) : target.end;
			void shiftWindowWithAnchor(start, end, true);
		}
	}
}

function collectChatImageSources(): Array<{ src: string }> {
	const items: Array<{ src: string }> = [];
	const mdImgRe = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
	for (const msg of visibleMessages) {
		if (msg.attachments) {
			for (const att of msg.attachments) {
				if (att.type === "image" && !att.isSticker && att.url) {
					items.push({ src: att.url });
				}
			}
		}
		if (msg.content?.includes("![")) {
			mdImgRe.lastIndex = 0;
			let m = mdImgRe.exec(msg.content);
			while (m !== null) {
				const safe = sanitizeChatUrl(m[1]);
				if (safe && !safe.includes("/assets/stickers/")) {
					items.push({ src: safe });
				}
				m = mdImgRe.exec(msg.content);
			}
		}
	}
	return items;
}

const hasUnloadedUnread = $derived(
	Boolean(
		room.sessionUnreadSince > 0 &&
			room.messages.length > 0 &&
			room.sessionUnreadSince < room.messages[0].createdAt &&
			room.hasMoreHistory,
	),
);

const firstUnreadMsgUid = $derived.by(() => {
	if (!room.sessionUnreadSince || hasUnloadedUnread) return "";
	const found = ungroupedMessages.find(
		(m) => m.createdAt > room.sessionUnreadSince,
	);
	return found
		? (activityTimeline.rowByEvent.get(found.msgUid) ?? found.msgUid)
		: "";
});

const awayDividerUid = $derived.by(() => {
	const anchor = liveUnreadAnchor;
	if (!anchor) return "";
	const first =
		ungroupedMessages.find((message) => message.msgUid === anchor.firstUid) ??
		ungroupedMessages.find((message) => message.createdAt >= anchor.firstAt);
	return first
		? (activityTimeline.rowByEvent.get(first.msgUid) ?? first.msgUid)
		: "";
});

const sessionDividerUid = $derived(
	awayDividerUid || sessionDividerDismissed ? "" : firstUnreadMsgUid,
);

const activeUnreadDividerUid = $derived(awayDividerUid || sessionDividerUid);

function hasHistoryDivider(uid: string): boolean {
	return (
		Boolean(uid) &&
		uid === activeUnreadDividerUid &&
		uid === revealedUnreadDividerUid
	);
}

function evaluateUnreadDividerReveal(): void {
	const targetUid = activeUnreadDividerUid;
	if (!targetUid) {
		if (revealedUnreadDividerUid) revealedUnreadDividerUid = "";
		return;
	}
	if (revealedUnreadDividerUid === targetUid) return;
	if (hasUnloadedUnread) {
		revealedUnreadDividerUid = targetUid;
		return;
	}
	const container = messageContainer;
	if (!container || container.clientHeight <= 0) return;
	const ch = container.clientHeight;
	const threshold = ch * UNREAD_DIVIDER_MIN_OVERFLOW_RATIO;
	const gap = Math.max(0, container.scrollHeight - ch - container.scrollTop);
	if (gap > threshold) {
		revealedUnreadDividerUid = targetUid;
		return;
	}
	const escapedUid =
		typeof CSS !== "undefined" && typeof CSS.escape === "function"
			? CSS.escape(targetUid)
			: targetUid.replace(/["\\]/g, "\\$&");
	const targetRow = container.querySelector<HTMLElement>(
		`[data-vrow-uid="${escapedUid}"]`,
	);
	if (!targetRow) {
		if (renderedWindow.start > 0) {
			revealedUnreadDividerUid = targetUid;
		}
		return;
	}
	const bounds = container.getBoundingClientRect();
	const rowRect = targetRow.getBoundingClientRect();
	const overflowTop = Math.max(0, bounds.top - rowRect.top);
	if (overflowTop > threshold) {
		revealedUnreadDividerUid = targetUid;
	}
}

let prevActiveUnreadDividerUid = "";
$effect(() => {
	const nextUid = activeUnreadDividerUid;
	void renderedMessages;
	if (nextUid !== prevActiveUnreadDividerUid) {
		if (prevActiveUnreadDividerUid) {
			measuredMsgHeights.delete(prevActiveUnreadDividerUid);
		}
		if (nextUid) {
			measuredMsgHeights.delete(nextUid);
		}
		if (revealedUnreadDividerUid && revealedUnreadDividerUid !== nextUid) {
			revealedUnreadDividerUid = "";
		}
		prevActiveUnreadDividerUid = nextUid;
		void tick().then(() => {
			measureMountedRows();
			evaluateUnreadDividerReveal();
		});
	} else if (nextUid && revealedUnreadDividerUid !== nextUid) {
		void tick().then(() => {
			evaluateUnreadDividerReveal();
		});
	}
});

const groupedState = $derived.by(() => {
	const continuations = new Set<string>();
	const hasNextInGroup = new Set<string>();
	for (let i = 1; i < visibleMessages.length; i++) {
		const prev = visibleMessages[i - 1];
		const curr = visibleMessages[i];
		const prevSelf = isChatMessageFromCurrentUser(prev, session.currentUser);
		const currSelf = isChatMessageFromCurrentUser(curr, session.currentUser);
		if (
			prevSelf === currSelf &&
			isGroupedContinuationMessage(prev, curr, hasHistoryDivider(curr.msgUid))
		) {
			continuations.add(curr.msgUid);
			hasNextInGroup.add(prev.msgUid);
		}
	}
	return { continuations, hasNextInGroup };
});

let prevGroupedContinuations = new Set<string>();
let prevGroupedHasNext = new Set<string>();
$effect(() => {
	const { continuations, hasNextInGroup } = groupedState;
	let changed = false;
	for (const uid of continuations) {
		if (!prevGroupedContinuations.has(uid)) {
			measuredMsgHeights.delete(uid);
			changed = true;
		}
	}
	for (const uid of prevGroupedContinuations) {
		if (!continuations.has(uid)) {
			measuredMsgHeights.delete(uid);
			changed = true;
		}
	}
	for (const uid of hasNextInGroup) {
		if (!prevGroupedHasNext.has(uid)) {
			measuredMsgHeights.delete(uid);
			changed = true;
		}
	}
	for (const uid of prevGroupedHasNext) {
		if (!hasNextInGroup.has(uid)) {
			measuredMsgHeights.delete(uid);
			changed = true;
		}
	}
	prevGroupedContinuations = new Set(continuations);
	prevGroupedHasNext = new Set(hasNextInGroup);
	if (changed) {
		void tick().then(() => {
			measureMountedRows();
		});
	}
});

const unreadBadgeCount = $derived.by(() => {
	if (!room.sessionUnreadSince) return 0;
	const loadedCount = visibleMessages.filter(
		(m) =>
			(activityTimeline.groups.get(m.msgUid)?.at(-1)?.createdAt ??
				m.createdAt) > room.sessionUnreadSince,
	).length;
	const serverCount = room.serverUnreadUserCount ?? 0;
	return hasUnloadedUnread ? Math.max(loadedCount, serverCount) : loadedCount;
});

const showUnreadJumpBar = $derived(
	Boolean(
		room.sessionUnreadSince > 0 &&
			unreadBadgeCount > 0 &&
			!unreadBarDismissed &&
			(isJumpingToUnread ||
				hasUnloadedUnread ||
				(unreadBadgeCount >= UNREAD_JUMP_BAR_MIN_COUNT &&
					!isUnreadDividerInView &&
					!hasVisitedUnreadDivider)),
	),
);

const activeAlertMessage = $derived.by<ChatMessageRecord | null>(() => {
	const targetUid =
		alertBannerUid ??
		(unreadMentionUids.length > 0
			? unreadMentionUids[unreadMentionUids.length - 1]
			: null);
	if (!targetUid) return null;
	return room.messages.find((m) => m.msgUid === targetUid) ?? null;
});

function getScrollGap(): number {
	if (!messageContainer) return 0;
	return Math.max(
		0,
		messageContainer.scrollHeight -
			messageContainer.scrollTop -
			messageContainer.clientHeight,
	);
}

function setScrollTopProgrammatically(nextTop: number) {
	if (!messageContainer) return;
	const maxScroll = Math.max(
		0,
		messageContainer.scrollHeight - messageContainer.clientHeight,
	);
	const clamped = Math.max(0, Math.min(nextTop, maxScroll));
	programmaticScrollUntil = performance.now() + 140;
	messageContainer.scrollTop = clamped;
	prevObservedScrollTop = Math.min(
		maxScroll,
		Math.max(0, messageContainer.scrollTop),
	);
	lastScrollHeight = messageContainer.scrollHeight;
	lastClientHeight = messageContainer.clientHeight;
}

function cancelProgrammaticScroll() {
	jumpSeq += 1;
	isSmoothScrolling = false;
	programmaticScrollUntil = 0;
}

function detachFromBottom() {
	isStickyAtBottom = false;
	showScrollBottomBtn = getScrollGap() > 180 || newMessagesWhileScrolled > 0;
}

function snapScrollToBottom() {
	if (!messageContainer?.clientHeight) return;
	const { scrollHeight, clientHeight, scrollTop } = messageContainer;
	if (scrollHeight - clientHeight - scrollTop > 1) {
		setScrollTopProgrammatically(scrollHeight);
	} else {
		const maxScroll = Math.max(0, scrollHeight - clientHeight);
		prevObservedScrollTop = Math.min(maxScroll, Math.max(0, scrollTop));
		lastScrollHeight = scrollHeight;
		lastClientHeight = clientHeight;
	}
	isStickyAtBottom = true;
	showScrollBottomBtn = false;
	newMessagesWhileScrolled = 0;
	markCurrentRoomReadIfReady();
}

function atStartOfRoomHistory(container: HTMLElement): boolean {
	return (
		!room.hasMoreHistory &&
		!room.isLoadingHistory &&
		renderedWindow.start === 0 &&
		container.scrollTop - scrollDeviation <= BOTTOM_SCROLL_TOLERANCE
	);
}

function updateUnreadDividerVisibility(manualScroll = false) {
	const container = messageContainer;
	const divider = activeUnreadDividerUid
		? container?.querySelector<HTMLElement>("[data-unread-divider]")
		: null;
	const bounds = container?.getBoundingClientRect();
	const rect = divider?.getBoundingClientRect();
	isUnreadDividerInView = Boolean(
		bounds &&
			rect &&
			rect.top >= bounds.top - BOTTOM_SCROLL_TOLERANCE &&
			rect.bottom <= bounds.bottom + BOTTOM_SCROLL_TOLERANCE,
	);
	if (
		container &&
		sessionDividerUid &&
		!timelineJump &&
		!isSmoothScrolling &&
		isChatPaneFocused() &&
		(isUnreadDividerInView || (manualScroll && atStartOfRoomHistory(container)))
	) {
		hasVisitedUnreadDivider = true;
	}
}

function updateHistoryAfterManualScroll() {
	updateUnreadDividerVisibility(true);
}

export function clearUnreadDivider(): void {
	liveUnreadAnchor = null;
	revealedUnreadDividerUid = "";
	sessionDividerDismissed = true;
	unreadBarDismissed = true;
	highlightUnreadDivider = false;
	if (isChatPaneFocused()) {
		markCurrentRoomReadIfReady();
	}
}

function clearReadSettleTimer(): void {
	if (readSettleTimer !== null) {
		window.clearTimeout(readSettleTimer);
		readSettleTimer = null;
	}
}

function getLatestReadTargets(): {
	tailTs: number;
	receiptMsg: ChatMessageRecord | undefined;
} {
	const tailTs = room.messages.reduce(
		(max, m) => Math.max(max, m.createdAt || 0),
		0,
	);
	let receiptMsg: ChatMessageRecord | undefined;
	for (let i = visibleMessages.length - 1; i >= 0; i--) {
		const m = visibleMessages[i];
		if ((m.kind === "user" || m.kind === "poll") && !m.recalled) {
			receiptMsg = m;
			break;
		}
	}
	if (!receiptMsg) {
		for (let i = room.messages.length - 1; i >= 0; i--) {
			const m = room.messages[i];
			if ((m.kind === "user" || m.kind === "poll") && !m.recalled) {
				receiptMsg = m;
				break;
			}
		}
	}
	return { tailTs, receiptMsg };
}

function hasUnreadBlockingAutoRead(): boolean {
	if (
		room.sessionUnreadSince <= 0 ||
		unreadBadgeCount <= 0 ||
		reachedBottomByUser ||
		unreadBarDismissed
	) {
		return false;
	}
	if (!hasUnloadedUnread && unreadBadgeCount < UNREAD_JUMP_BAR_MIN_COUNT) {
		return false;
	}
	return (
		hasUnloadedUnread || (!isUnreadDividerInView && !hasVisitedUnreadDivider)
	);
}

function markCurrentRoomReadIfReady(): void {
	if (!isChatPaneFocused()) {
		paneFocusedSince = 0;
		clearReadSettleTimer();
		return;
	}
	if (
		!room.isRoomReady ||
		!messageContainer ||
		messageContainer.clientHeight <= 0 ||
		session.targetMessageUid ||
		timelineJump ||
		isSmoothScrolling ||
		isShiftingWindow ||
		scrollDeviation !== 0 ||
		renderedWindow.end < visibleMessages.length ||
		(!isStickyAtBottom &&
			(renderedWindow.start > 0 ||
				messageContainer.scrollHeight - messageContainer.clientHeight >
					BOTTOM_SCROLL_TOLERANCE)) ||
		getScrollGap() > BOTTOM_SCROLL_TOLERANCE ||
		hasUnreadBlockingAutoRead()
	) {
		return;
	}

	const now = Date.now();
	if (paneFocusedSince <= 0) paneFocusedSince = now;
	const elapsed = now - paneFocusedSince;
	if (elapsed < READ_FOCUS_SETTLE_MS) {
		if (readSettleTimer === null) {
			readSettleTimer = window.setTimeout(() => {
				readSettleTimer = null;
				markCurrentRoomReadIfReady();
			}, READ_FOCUS_SETTLE_MS - elapsed);
		}
		return;
	}
	const { tailTs, receiptMsg } = getLatestReadTargets();
	const readTs = Math.max(tailTs, receiptMsg?.createdAt || 0);
	if (readTs <= 0) return;
	const userKey = session.currentUser?.userKey || "guest";
	const seenKey = `${room.currentRoom}:${userKey}:${receiptMsg?.msgUid || ""}:${readTs}`;
	if (seenKey !== lastWrittenSeenMsgKey) {
		if (!engine.markRead(readTs, receiptMsg?.msgUid)) return;
		lastWrittenSeenMsgKey = seenKey;
	}
	isStickyAtBottom = true;
	showScrollBottomBtn = false;
	newMessagesWhileScrolled = 0;
	unreadBarDismissed = true;
	// 上报已读后温和保留当前横杠供用户对照，仅结束本轮离开状态；
	// 若本轮未读消息较少、未达到显示横杠阈值，则直接清理锚点避免残留。
	if (liveUnreadAnchor?.awayWaveActive) {
		liveUnreadAnchor =
			revealedUnreadDividerUid === activeUnreadDividerUid
				? { ...liveUnreadAnchor, awayWaveActive: false }
				: null;
	}
}

function handleMessageScroll() {
	if (!messageContainer) return;
	evaluateUnreadDividerReveal();
	const sh = messageContainer.scrollHeight;
	const ch = messageContainer.clientHeight;
	const maxScroll = Math.max(0, sh - ch);
	const st = Math.min(maxScroll, Math.max(0, messageContainer.scrollTop));
	const gap = Math.max(0, maxScroll - st);

	const viewportHeightChanged = lastClientHeight > 0 && ch !== lastClientHeight;
	const layoutChanged =
		viewportHeightChanged || (lastScrollHeight > 0 && sh !== lastScrollHeight);
	// overscroll-behavior-y 同时影响两端，靠近底部时提前恢复原生回弹。
	nearHistoryTop = st < gap && st <= ch;
	const movedUpward = st < prevObservedScrollTop - 0.5;
	const movedDownward = st > prevObservedScrollTop + 0.5;
	const clampedByLayout =
		layoutChanged &&
		prevObservedScrollTop > maxScroll &&
		gap <= BOTTOM_SCROLL_TOLERANCE &&
		!isSmoothScrolling;
	const isProgrammaticEcho =
		!isUserTouching &&
		!isSmoothScrolling &&
		performance.now() < programmaticScrollUntil &&
		Math.abs(st - prevObservedScrollTop) <= 4;

	lastScrollHeight = sh;
	lastClientHeight = ch;
	prevObservedScrollTop = st;

	if (isProgrammaticEcho || isShiftingWindow) {
		return;
	}

	if (
		followsLayoutAtBottom &&
		((session.isAnyPanelResizing && !isUserTouching) ||
			(layoutChanged && (!movedUpward || clampedByLayout)))
	) {
		return;
	}

	if (
		(movedUpward || movedDownward) &&
		(!layoutChanged || isUserTouching) &&
		!timelineJump &&
		!isSmoothScrolling &&
		isChatPaneFocused() &&
		showUnreadJumpBar
	) {
		checkingHistoryAfterScroll = true;
		updateHistoryAfterManualScroll();
	}

	isActivelyScrolling = true;
	scheduleScrollSettled();
	if (
		(st <= 2 && scrollDeviation < 0) ||
		(renderedWindow.end >= visibleMessages.length &&
			gap <= 2 &&
			scrollDeviation > 0)
	) {
		commitScrollDeviation();
	}

	if (gap >= 120) {
		suppressStickyScrollUntil = 0;
	}

	const reachedBottom = gap <= BOTTOM_SCROLL_TOLERANCE && scrollDeviation === 0;
	if (reachedBottom && movedDownward && !timelineJump && !isSmoothScrolling) {
		suppressStickyScrollUntil = 0;
		reachedBottomByUser = true;
		isStickyAtBottom = true;
		if (renderedWindow.end < visibleMessages.length) {
			void scrollToBottom();
			return;
		}
	} else if (!reachedBottom || Date.now() < suppressStickyScrollUntil) {
		isStickyAtBottom = false;
	}

	if (isStickyAtBottom || gap <= BOTTOM_SCROLL_TOLERANCE) {
		newMessagesWhileScrolled = 0;
		showScrollBottomBtn = false;
		markCurrentRoomReadIfReady();
	} else {
		showScrollBottomBtn = gap > 180 || newMessagesWhileScrolled > 0;
	}

	if (
		virtualEnabled &&
		(st <= 220 ||
			lastEdgeCheckScrollTop < 0 ||
			Math.abs(st - lastEdgeCheckScrollTop) >= EDGE_CHECK_STEP_PX)
	) {
		lastEdgeCheckScrollTop = st;
		checkVirtualWindowEdges(true);
	}

	maybeTriggerAutoLoadOlderHistory();
}

function ensureTailWindowForBottom() {
	const len = visibleMessages.length;
	if (!virtualEnabled || renderedWindow.end >= len) return;
	measureMountedRows();
	windowEnd = len;
	windowStart = Math.max(0, len - WINDOW_TARGET_COUNT);
}

// iOS 状态栏只会让根文档回顶。保持 10px 页面滚动余量监听系统回顶，再平滑滚动虚拟列表。
$effect(() => {
	const root = document.documentElement;
	const isIOS =
		root.hasAttribute("data-is-iphone") ||
		/iPhone|iPod|iPad/i.test(navigator.userAgent) ||
		(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
	if (
		!isIOS ||
		!(session.isMobileLayout || session.isTabletLayout) ||
		!session.isChatPaneActive
	) {
		return;
	}
	root.setAttribute("data-chat-native-top", "");
	void root.offsetHeight;

	let wasArmed = window.scrollY >= 1;
	let isWindowTouching = false;
	let touchReleaseTimer: number | null = null;
	let rearmTimer: number | null = null;
	let armRaf = 0;

	const clearRearmTimer = () => {
		if (rearmTimer !== null) {
			window.clearTimeout(rearmTimer);
			rearmTimer = null;
		}
	};

	const clearTouchReleaseTimer = () => {
		if (touchReleaseTimer !== null) {
			window.clearTimeout(touchReleaseTimer);
			touchReleaseTimer = null;
		}
	};

	const canArm = () =>
		!root.hasAttribute("data-chat-keyboard-open") &&
		(window.visualViewport?.scale ?? 1) <= 1.01;

	const arm = () => {
		if (!canArm()) {
			wasArmed = false;
			return;
		}
		if (window.scrollY < 1) {
			window.scrollTo({ top: 10, left: 0, behavior: "instant" });
		}
		if (
			window.scrollY >= 1 ||
			root.scrollHeight > window.innerHeight + 1
		) {
			wasArmed = true;
		}
	};

	const onWindowTouchStart = () => {
		clearTouchReleaseTimer();
		isWindowTouching = true;
	};

	const onWindowTouchEnd = () => {
		clearTouchReleaseTimer();
		touchReleaseTimer = window.setTimeout(() => {
			touchReleaseTimer = null;
			isWindowTouching = false;
		}, 80);
	};

	const onPageScroll = () => {
		if (!canArm()) {
			wasArmed = false;
			clearRearmTimer();
			return;
		}
		if (window.scrollY >= 1) {
			wasArmed = true;
			clearRearmTimer();
			return;
		}
		// 仅在已预置且非页面内手指拖拽时视为系统状态栏/灵动岛点击回顶
		const tappedStatusBar = wasArmed && !isWindowTouching;
		wasArmed = false;
		if (tappedStatusBar && isChatPaneVisible()) {
			void scrollToHistoryTop();
		}
		clearRearmTimer();
		rearmTimer = window.setTimeout(() => {
			rearmTimer = null;
			if (window.scrollY < 1) arm();
		}, 240);
	};

	arm();
	armRaf = window.requestAnimationFrame(() => {
		armRaf = 0;
		if (window.scrollY < 1) arm();
	});

	const rearmOnReturn = () => {
		if (!document.hidden && window.scrollY < 1) arm();
	};

	window.addEventListener("touchstart", onWindowTouchStart, {
		passive: true,
		capture: true,
	});
	window.addEventListener("touchend", onWindowTouchEnd, {
		passive: true,
		capture: true,
	});
	window.addEventListener("touchcancel", onWindowTouchEnd, {
		passive: true,
		capture: true,
	});
	window.addEventListener("scroll", onPageScroll, { passive: true });
	window.addEventListener("pageshow", rearmOnReturn);
	document.addEventListener("visibilitychange", rearmOnReturn);

	return () => {
		clearRearmTimer();
		clearTouchReleaseTimer();
		if (armRaf) window.cancelAnimationFrame(armRaf);
		window.removeEventListener("touchstart", onWindowTouchStart, true);
		window.removeEventListener("touchend", onWindowTouchEnd, true);
		window.removeEventListener("touchcancel", onWindowTouchEnd, true);
		window.removeEventListener("scroll", onPageScroll);
		window.removeEventListener("pageshow", rearmOnReturn);
		document.removeEventListener("visibilitychange", rearmOnReturn);
		root.removeAttribute("data-chat-native-top");
		if (window.scrollY !== 0) {
			window.scrollTo({ top: 0, left: 0, behavior: "instant" });
		}
	};
});

async function scrollToHistoryTop(): Promise<void> {
	if (!messageContainer || timelineJump || !room.isRoomReady) return;
	stopMomentumScroll(messageContainer);
	cancelProgrammaticScroll();
	const seq = jumpSeq;
	const roomId = room.currentRoom;
	isSmoothScrolling = true;
	try {
		clearScrollEndTimer();
		isActivelyScrolling = false;
		commitScrollDeviation();
		detachFromBottom();

		// 已在首条时复用进行中的翻页，避免连续点击重复请求。
		if (messageContainer.scrollTop <= 2 && room.hasMoreHistory) {
			if (!(await triggerAutoLoadOlderHistory())) return;
			await tick();
			if (seq !== jumpSeq || roomId !== room.currentRoom) return;
		}
		ensureTargetIndexInWindow(0);
		await tick();
		if (seq !== jumpSeq || roomId !== room.currentRoom || !messageContainer) return;
		stopMomentumScroll(messageContainer);
		measureMountedRows();

		const container = messageContainer;
		const maxStartGap = Math.max(800, container.clientHeight * 1.6);
		if (container.scrollTop > maxStartGap) {
			setScrollTopProgrammatically(maxStartGap);
		}
		await smoothScrollContainerTo(container, 0, seq, false, true);
		if (seq !== jumpSeq || roomId !== room.currentRoom || !messageContainer) return;
		nearHistoryTop = getScrollGap() > 0;
		showScrollBottomBtn = nearHistoryTop;
		maybeTriggerAutoLoadOlderHistory();
	} finally {
		if (seq === jumpSeq) {
			isSmoothScrolling = false;
		}
	}
}

function stopMomentumScroll(container: HTMLElement | null) {
	if (!container) return;
	const prevOverflowY = container.style.overflowY;
	container.style.overflowY = "hidden";
	void container.offsetHeight;
	container.style.overflowY = prevOverflowY;
}

function returnToLatest() {
	timelineJump = null;
	historyScrollAnchor = null;
	void scrollToBottom(true);
}

export async function scrollToBottom(smooth = false): Promise<void> {
	if (smooth && !isChatPaneVisible()) return;
	suppressStickyScrollUntil = 0;
	clearScrollEndTimer();
	isActivelyScrolling = false;
	lastEdgeCheckScrollTop = -1;
	if (!smooth) {
		applyStageTransform(0);
		ensureTailWindowForBottom();
		await tick();
		if (!followsLayoutAtBottom || !messageContainer?.clientHeight) return;
		snapScrollToBottom();
		measureMountedRows();
		if (typeof window !== "undefined") {
			window.requestAnimationFrame(() => {
				if (followsLayoutAtBottom) {
					snapScrollToBottom();
				}
			});
		}
		return;
	}

	stopMomentumScroll(messageContainer);
	cancelProgrammaticScroll();
	const seq = jumpSeq;
	isSmoothScrolling = true;
	try {
		commitScrollDeviation();
		isStickyAtBottom = false;
		ensureTailWindowForBottom();
		await tick();
		if (seq !== jumpSeq || !messageContainer || !isChatPaneVisible()) return;
		stopMomentumScroll(messageContainer);
		measureMountedRows();

		const container = messageContainer;
		const maxStartGap = Math.max(800, container.clientHeight * 1.6);
		const preTarget = Math.max(
			0,
			container.scrollHeight - container.clientHeight - maxStartGap,
		);
		if (container.scrollTop < preTarget) {
			setScrollTopProgrammatically(preTarget);
		}
		const targetTop = Math.max(
			0,
			container.scrollHeight - container.clientHeight,
		);
		const completed = await smoothScrollContainerTo(
			container,
			targetTop,
			seq,
			true,
		);
		if (seq !== jumpSeq) return;
		if (completed && isChatPaneVisible()) {
			reachedBottomByUser = true;
			snapScrollToBottom();
		}
	} finally {
		if (seq === jumpSeq) {
			isSmoothScrolling = false;
		}
	}
}

function smoothScrollContainerTo(
	container: HTMLElement,
	targetTop: number,
	seq: number,
	trackBottom = false,
	allowVisibleOnly = false,
): Promise<boolean> {
	const startTop = container.scrollTop;
	const initialTarget = trackBottom
		? Math.max(0, container.scrollHeight - container.clientHeight)
		: targetTop;
	const delta = initialTarget - startTop;
	if (Math.abs(delta) <= 8) {
		setScrollTopProgrammatically(initialTarget);
		return Promise.resolve(true);
	}

	const duration = Math.min(
		480,
		Math.max(240, Math.round(Math.abs(delta) * 0.22)),
	);
	isSmoothScrolling = true;
	return new Promise((resolve) => {
		const startTime = performance.now();
		const step = (now: number) => {
			if (
				seq !== jumpSeq ||
				!(trackBottom || allowVisibleOnly
					? isChatPaneVisible()
					: isChatPaneFocused())
			) {
				if (seq === jumpSeq) isSmoothScrolling = false;
				resolve(false);
				return;
			}
			const elapsed = now - startTime;
			const progress = Math.min(1, elapsed / duration);
			const eased = 1 - (1 - progress) ** 3;
			const endTop = trackBottom
				? Math.max(0, container.scrollHeight - container.clientHeight)
				: targetTop;
			setScrollTopProgrammatically(startTop + (endTop - startTop) * eased);
			if (progress < 1) {
				requestAnimationFrame(step);
			} else {
				setScrollTopProgrammatically(endTop);
				isSmoothScrolling = false;
				resolve(true);
			}
		};
		requestAnimationFrame(step);
	});
}

function ensureTargetIndexInWindow(targetIdx: number) {
	if (!virtualEnabled || targetIdx < 0) return;
	const len = visibleMessages.length;
	if (targetIdx >= renderedWindow.start && targetIdx < renderedWindow.end) {
		return;
	}
	measureMountedRows();
	let nextStart = Math.max(0, targetIdx - WINDOW_HALF_COUNT);
	const nextEnd = Math.min(len, nextStart + WINDOW_TARGET_COUNT);
	if (nextEnd === len) {
		nextStart = Math.max(0, len - WINDOW_TARGET_COUNT);
	}
	windowStart = nextStart;
	windowEnd = nextEnd;
}

export async function jumpToMessage(
	msgUid: string,
	smooth = false,
): Promise<void> {
	if (await jumpInTimeline(msgUid, smooth)) {
		unreadMentionUids = unreadMentionUids.filter((id) => id !== msgUid);
		if (alertBannerUid === msgUid) alertBannerUid = null;
	}
}

export async function locateFeedMessage(msg: ChatMessageRecord): Promise<void> {
	onCloseHeaderMenus();
	if (msg.threadRootUid && !loadedMainRootIds.has(msg.threadRootUid)) {
		const rootMsg =
			room.messages.find(
				(m) =>
					m.msgUid === msg.threadRootUid ||
					m.matrixEventId === msg.threadRootUid,
			) ?? null;
		onOpenThreadWithJump(msg.threadRootUid, rootMsg, msg.msgUid);
		unreadMentionUids = unreadMentionUids.filter((id) => id !== msg.msgUid);
		if (alertBannerUid === msg.msgUid) alertBannerUid = null;
		return;
	}
	await jumpToMessage(msg.msgUid);
}

async function jumpInTimeline(
	msgUid?: string,
	smooth = false,
	alignStart = false,
): Promise<boolean> {
	if (!room.isRoomReady || (timelineJump && timelineJump.uid === msgUid)) {
		return false;
	}

	const request = { uid: msgUid };
	const jumpRoom = room.currentRoom;
	const initSeq = room.roomInitSeq;
	const stillCurrent = () =>
		timelineJump === request &&
		room.currentRoom === jumpRoom &&
		room.roomInitSeq === initSeq;
	cancelProgrammaticScroll();
	timelineJump = request;
	const findMessage = () =>
		room.messages.find(
			(m) => m.msgUid === msgUid || m.matrixEventId === msgUid,
		);

	try {
		if ((msgUid ? !findMessage() : hasUnloadedUnread) && room.hasMoreHistory) {
			if (room.isLoadingHistory) {
				await engine.loadHistory();
				await tick();
				if (!stillCurrent()) return false;
			}
			prepareHistoryScrollAnchor();
			const loaded = await engine.loadHistoryForJump(
				msgUid ? { uid: msgUid } : { since: room.sessionUnreadSince },
				stillCurrent,
			);
			await tick();
			if (!stillCurrent()) return false;
			if (!loaded) {
				session.showNotice("历史消息加载失败，点击跳转重试");
				return false;
			}
		}

		const targetMsg = msgUid ? findMessage() : undefined;
		const targetUid = targetMsg?.msgUid || (!msgUid ? firstUnreadMsgUid : "");
		const rowUid = activityTimeline.rowByEvent.get(targetUid) ?? targetUid;
		const targetIdx = visibleMessages.findIndex((m) => m.msgUid === rowUid);
		if (msgUid && targetMsg?.threadRootUid && targetIdx < 0) {
			const rootMsg =
				room.messages.find(
					(m) =>
						m.msgUid === targetMsg.threadRootUid ||
						m.matrixEventId === targetMsg.threadRootUid,
				) ?? null;
			onOpenThreadWithJump(targetMsg.threadRootUid, rootMsg, targetUid);
			return true;
		}
		if (targetIdx < 0) {
			session.showNotice(
				msgUid ? "找不到这条消息，可能已被撤回或删除" : "找不到未读起点",
			);
			return false;
		}

		const seq = ++jumpSeq;
		clearScrollEndTimer();
		isActivelyScrolling = false;
		commitScrollDeviation();
		onCloseHeaderMenus();
		suppressStickyScrollUntil = Date.now() + 900;
		isStickyAtBottom = false;
		if (smooth && highlightedMsgUid === targetUid) highlightedMsgUid = "";
		ensureTargetIndexInWindow(targetIdx);
		const targetActivity = activityTimeline.groups.get(rowUid);
		if (
			msgUid &&
			!alignStart &&
			targetActivity &&
			targetActivity.length > 1 &&
			!targetActivity.some((event) => expandedActivity.has(event.msgUid))
		) {
			toggleRoomActivity(targetActivity, true);
		}
		await tick();
		if (!stillCurrent() || seq !== jumpSeq) return false;

		measureMountedRows();
		const container = messageContainer;
		const target = container?.querySelector<HTMLElement>(
			alignStart
				? "[data-away-divider]"
				: msgUid
					? `[data-msg-uid="${CSS.escape(targetUid)}"], [data-system-msg-uid="${CSS.escape(targetUid)}"]`
					: "[data-unread-divider]",
		);
		if (!container || !target) {
			session.showNotice("暂时无法定位，点击跳转重试");
			return false;
		}
		const cRect = container.getBoundingClientRect();
		const rect = target.getBoundingClientRect();
		const offset = alignStart ? 12 : (cRect.height - rect.height) / 2;
		const targetTop = Math.max(
			0,
			Math.min(
				container.scrollHeight - container.clientHeight,
				container.scrollTop + rect.top - cRect.top - offset,
			),
		);
		if (
			smooth &&
			!window.matchMedia("(prefers-reduced-motion: reduce)").matches
		) {
			const maxGlide = Math.min(800, container.clientHeight * 1.25);
			const distance = targetTop - container.scrollTop;
			if (virtualEnabled && Math.abs(distance) > maxGlide) {
				setScrollTopProgrammatically(
					targetTop - Math.sign(distance) * maxGlide,
				);
			}
			const completed = await smoothScrollContainerTo(
				container,
				targetTop,
				seq,
			);
			if (!completed || !stillCurrent() || seq !== jumpSeq) return false;
		} else {
			setScrollTopProgrammatically(targetTop);
		}
		showScrollBottomBtn = getScrollGap() > 180 || newMessagesWhileScrolled > 0;

		if (msgUid) {
			highlightedMsgUid = targetUid;
			if (highlightClearTimer !== null)
				window.clearTimeout(highlightClearTimer);
			highlightClearTimer = window.setTimeout(() => {
				highlightedMsgUid = "";
			}, 3800);
		} else {
			hasVisitedUnreadDivider = true;
			unreadBarDismissed = true;
			highlightUnreadDivider = true;
			if (unreadHighlightTimer !== null) {
				window.clearTimeout(unreadHighlightTimer);
			}
			unreadHighlightTimer = window.setTimeout(() => {
				highlightUnreadDivider = false;
			}, 2200);
		}
		return true;
	} finally {
		if (timelineJump === request) timelineJump = null;
	}
}

function handleJumpToUnread() {
	void jumpInTimeline();
}

function dismissUnreadBar() {
	if (isJumpingToUnread) timelineJump = null;
	unreadBarDismissed = true;
}

function triggerAutoLoadOlderHistory(manualClick = false): Promise<boolean> {
	if (!room.hasMoreHistory || !messageContainer) {
		return Promise.resolve(false);
	}
	if (room.isLoadingHistory) return engine.loadHistory();
	prepareHistoryScrollAnchor(manualClick);
	return engine.loadHistory();
}

function prepareHistoryScrollAnchor(manualClick = false) {
	if (!messageContainer) return;
	isStickyAtBottom = false;
	measureMountedRows();
	let anchorUid = visibleMessages[0]?.msgUid || room.messages[0]?.msgUid || "";
	let anchorOffsetInViewport: number | null = null;
	const cRect = messageContainer.getBoundingClientRect();
	const rowEls =
		messageContainer.querySelectorAll<HTMLElement>("[data-vrow-uid]");
	for (const el of rowEls) {
		const rect = el.getBoundingClientRect();
		if (rect.bottom > cRect.top) {
			anchorUid = el.dataset.vrowUid || anchorUid;
			anchorOffsetInViewport = rect.top - cRect.top;
			break;
		}
	}
	historyScrollAnchor = {
		anchorUid,
		anchorOffsetInViewport,
		prevScrollHeight: messageContainer.scrollHeight,
		prevScrollTop: messageContainer.scrollTop - scrollDeviation,
		manualClick,
	};
}

function dismissAlertBanner() {
	if (activeAlertMessage) {
		unreadMentionUids = unreadMentionUids.filter(
			(id) => id !== activeAlertMessage.msgUid,
		);
	}
	alertBannerUid = null;
	if (alertAutoHideTimer !== null) {
		window.clearTimeout(alertAutoHideTimer);
		alertAutoHideTimer = null;
	}
}

onMount(() => {
	setChatLightboxSourceProvider(collectChatImageSources);
	const onVisibilityChange = () => {
		if (document.hidden) saveReadingPlace();
		else if (session.isMobileLayout && hasInitialBottomScrolledForRoom) {
			// 原页面还在，沿用 DOM 中的阅读位置。
			try { sessionStorage.removeItem(readingPlaceKey); } catch { /* 可选存储 */ }
		}
	};
	document.addEventListener("visibilitychange", onVisibilityChange);
	window.addEventListener("pagehide", saveReadingPlace);

	const updateImageConstraints = () => {
		if (session.isAnyPanelResizing || !messageContentEl?.clientWidth) return;
		const style = getComputedStyle(messageContentEl);
		const bubbleWidth =
			messageContentEl.clientWidth *
			(Number.parseFloat(
				style.getPropertyValue("--chat-message-bubble-max-width"),
			) /
				100);
		const padding = Number.parseFloat(
			style.getPropertyValue("--chat-message-bubble-padding-x"),
		);
		const maxImageWidth = Math.max(
			1,
			Math.round(bubbleWidth - 2 * padding - 2),
		);
		const rem = Number.parseFloat(
			getComputedStyle(document.documentElement).fontSize,
		);
		if (maxImageWidth === estimatedImageWidth && rem === rootFontSize) return;
		measuredMsgHeights.clear();
		estimatedImageWidth = maxImageWidth;
		rootFontSize = rem;
		measureMountedRows();
	};
	updateImageConstraints();
	void scrollToBottom();

	const followBottomAfterLayout = () => {
		if (!session.isAnyPanelResizing) {
			updateImageConstraints();
		}
		if (
			followsLayoutAtBottom &&
			!isUserTouching &&
			(!isActivelyScrolling || session.isAnyPanelResizing) &&
			!isSmoothScrolling &&
			!isShiftingWindow
		) {
			snapScrollToBottom();
		}
	};
	syncTimelineConstraints = followBottomAfterLayout;

	const resizeObserver =
		typeof ResizeObserver !== "undefined"
			? new ResizeObserver(followBottomAfterLayout)
			: null;
	if (messageContainer) {
		resizeObserver?.observe(messageContainer);
	}
	if (messageContentEl) {
		resizeObserver?.observe(messageContentEl);
	}

	const handleImageResize = (event: Event) => {
		const { apply } = (event as CustomEvent<ChatImageResizeDetail>).detail;
		const row = (event.target as HTMLElement).closest<HTMLElement>(
			"[data-vrow-uid]",
		);
		if (!row?.dataset.vrowUid || !messageContainer) return;

		event.preventDefault();
		const container = messageContainer;
		const anchor =
			virtualEnabled && !isShiftingWindow && !followsLayoutAtBottom
				? findVisibleViewportAnchor(renderedWindow.start, renderedWindow.end)
				: null;
		flushSync(apply);
		recordRowHeight(row.dataset.vrowUid, row.getBoundingClientRect().height);
		if (anchor) {
			const el = container.querySelector<HTMLElement>(
				`[data-vrow-uid="${CSS.escape(anchor.uid)}"]`,
			);
			if (el) {
				const top =
					el.getBoundingClientRect().top -
					container.getBoundingClientRect().top +
					container.scrollTop;
				compensateLayoutDrift(top - anchor.contentTop);
			}
		}
		followBottomAfterLayout();
	};
	messageContainer?.addEventListener("chat-image-resize", handleImageResize);

	const handleMediaLoad = (e: Event) => {
		const target = e.target as HTMLElement | null;
		if (target?.classList.contains("chat-msg-image")) return;
		if (target && (target.tagName === "IMG" || target.tagName === "VIDEO")) {
			const row = target.closest<HTMLElement>("[data-vrow-uid]");
			if (row?.dataset.vrowUid) {
				const h = row.getBoundingClientRect().height;
				if (h > 0) recordRowHeight(row.dataset.vrowUid, h);
			}
			followBottomAfterLayout();
		}
	};
	messageContainer?.addEventListener("load", handleMediaLoad, true);

	const handleContainerPointerDown = () => {
		cancelProgrammaticScroll();
	};

	const handleContainerWheel = (e: WheelEvent) => {
		cancelProgrammaticScroll();
		if (e.deltaY < 0) {
			detachFromBottom();
			if (showUnreadJumpBar) {
				checkingHistoryAfterScroll = true;
				scheduleScrollSettled();
			}
		}
	};

	const handleContainerTouchStart = (e: TouchEvent) => {
		cancelProgrammaticScroll();
		if (e.touches.length === 1) {
			isUserTouching = true;
			touchMinY = e.touches[0].clientY;
		}
	};

	const handleContainerTouchMove = (e: TouchEvent) => {
		if (!isUserTouching || e.touches.length !== 1) return;
		const curY = e.touches[0].clientY;
		if (curY < touchMinY) {
			touchMinY = curY;
		}
		if (curY - touchMinY > 6) {
			detachFromBottom();
			if (showUnreadJumpBar) {
				checkingHistoryAfterScroll = true;
			}
		}
	};

	const handleContainerTouchEnd = () => {
		isUserTouching = false;
		scheduleScrollSettled();
	};

	const handleContainerScrollEnd = () => {
		if (!isUserTouching && !isSmoothScrolling && !isShiftingWindow) {
			handleScrollSettled();
		}
	};

	messageContainer?.addEventListener(
		"pointerdown",
		handleContainerPointerDown,
		{ passive: true },
	);
	messageContainer?.addEventListener("wheel", handleContainerWheel, {
		passive: true,
	});
	messageContainer?.addEventListener("touchstart", handleContainerTouchStart, {
		passive: true,
	});
	messageContainer?.addEventListener("touchmove", handleContainerTouchMove, {
		passive: true,
	});
	messageContainer?.addEventListener("touchend", handleContainerTouchEnd, {
		passive: true,
	});
	messageContainer?.addEventListener("touchcancel", handleContainerTouchEnd, {
		passive: true,
	});
	messageContainer?.addEventListener("scrollend", handleContainerScrollEnd, {
		passive: true,
	});

	return () => {
		document.removeEventListener("visibilitychange", onVisibilityChange);
		window.removeEventListener("pagehide", saveReadingPlace);
		syncTimelineConstraints = null;
		resizeObserver?.disconnect();
		messageContainer?.removeEventListener("load", handleMediaLoad, true);
		messageContainer?.removeEventListener(
			"chat-image-resize",
			handleImageResize,
		);
		messageContainer?.removeEventListener(
			"pointerdown",
			handleContainerPointerDown,
		);
		messageContainer?.removeEventListener("wheel", handleContainerWheel);
		messageContainer?.removeEventListener(
			"touchstart",
			handleContainerTouchStart,
		);
		messageContainer?.removeEventListener(
			"touchmove",
			handleContainerTouchMove,
		);
		messageContainer?.removeEventListener("touchend", handleContainerTouchEnd);
		messageContainer?.removeEventListener(
			"touchcancel",
			handleContainerTouchEnd,
		);
		messageContainer?.removeEventListener(
			"scrollend",
			handleContainerScrollEnd,
		);
		clearScrollEndTimer();
		clearReadSettleTimer();
		if (alertAutoHideTimer !== null) window.clearTimeout(alertAutoHideTimer);
		if (highlightClearTimer !== null) window.clearTimeout(highlightClearTimer);
		if (unreadHighlightTimer !== null) {
			window.clearTimeout(unreadHighlightTimer);
		}
		setChatLightboxSourceProvider(null);
	};
});

let wasInspectorResizing = false;
$effect(() => {
	const resizing = session.isAnyPanelResizing;
	if (wasInspectorResizing && !resizing) {
		syncTimelineConstraints?.();
	}
	wasInspectorResizing = resizing;
});

// 键盘收起或滚动刚结束时，列表可能已到底，但滚动事件尚未恢复跟随。
$effect.pre(() => {
	if (!session.isMobileLayout || visibleMessages.length <= prevVisibleCount) return;
	if (
		!isStickyAtBottom &&
		!isUserTouching &&
		!timelineJump &&
		!session.targetMessageUid &&
		!historyScrollAnchor &&
		Date.now() >= suppressStickyScrollUntil &&
		messageContainer?.clientHeight &&
		isChatPaneVisible() &&
		getScrollGap() <= 2
	) {
		isStickyAtBottom = true;
	}
});

$effect(() => {
	const currentRoomId = room.currentRoom;
	const msgs = room.messages;
	const visMsgs = visibleMessages;
	const visLen = visMsgs.length;
	const userKey = session.currentUser?.userKey || "";
	const initSeq = room.roomInitSeq;
	const ready = room.isRoomReady;

	if (initializedRoom !== currentRoomId) {
		initializedRoom = currentRoomId;
		hydratedRoomKey = "";
		hasInitialBottomScrolledForRoom = false;
		lastWrittenSeenMsgKey = "";
		seenMessageUids = new Set();
		measuredMsgHeights.clear();
		expandedActivity.clear();
		clearScrollEndTimer();
		clearReadSettleTimer();
		isActivelyScrolling = false;
		lastEdgeCheckScrollTop = -1;
		applyStageTransform(0);
		virtualEnabled = false;
		windowStart = 0;
		windowEnd = visLen;
		prevVisibleCount = visLen;
		historyScrollAnchor = null;
		checkingHistoryAfterScroll = false;
		timelineJump = null;
		prevObservedScrollTop = 0;
		lastScrollHeight = 0;
		lastClientHeight = 0;
		isStickyAtBottom = true;
		unreadMentionUids = [];
		alertBannerUid = null;
		unreadBarDismissed = false;
		sessionDividerDismissed = false;
		isUnreadDividerInView = false;
		hasVisitedUnreadDivider = false;
		highlightUnreadDivider = false;
		showScrollBottomBtn = false;
		newMessagesWhileScrolled = 0;
		maxKnownCreatedAt = 0;
		liveUnreadAnchor = null;
		if (!session.targetMessageUid) {
			void scrollToBottom();
		}
	}

	if (!ready) {
		return;
	}

	const roomHydrationTag = `${currentRoomId}:${userKey}:${initSeq}`;
	if (msgs.length > 0 && hydratedRoomKey !== roomHydrationTag) {
		hydratedRoomKey = roomHydrationTag;
		const isFirstHydration = !hasInitialBottomScrolledForRoom;
		const savedPlace = isFirstHydration && session.isMobileLayout ? takeReadingPlace() : null;
		const resume = !session.targetMessageUid && !timelineJump ? savedPlace : null;
		hasInitialBottomScrolledForRoom = true;
		lastWrittenSeenMsgKey = "";
		reachedBottomByUser = false;
		if (isFirstHydration) {
			unreadBarDismissed = false;
			sessionDividerDismissed = false;
			isUnreadDividerInView = false;
			hasVisitedUnreadDivider = false;
		}
		seenMessageUids = new Set(msgs.map((m) => m.msgUid));
		maxKnownCreatedAt = msgs.reduce((max, m) => Math.max(max, m.createdAt), 0);

		if (visLen > VIRTUAL_ENABLE_THRESHOLD) {
			virtualEnabled = true;
			const targetUid = session.targetMessageUid || resume?.uid;
			const targetIdx = targetUid
				? visMsgs.findIndex((m) => m.msgUid === targetUid)
				: -1;
			if (targetIdx >= 0) {
				let nextStart = Math.max(0, targetIdx - WINDOW_HALF_COUNT);
				const nextEnd = Math.min(visLen, nextStart + WINDOW_TARGET_COUNT);
				if (nextEnd === visLen) {
					nextStart = Math.max(0, visLen - WINDOW_TARGET_COUNT);
				}
				windowStart = nextStart;
				windowEnd = nextEnd;
			} else if (isFirstHydration || isStickyAtBottom) {
				windowEnd = visLen;
				windowStart = Math.max(0, visLen - WINDOW_TARGET_COUNT);
			} else {
				windowEnd = Math.min(windowEnd, visLen);
				windowStart = Math.min(windowStart, windowEnd);
			}
		} else {
			virtualEnabled = false;
			windowStart = 0;
			windowEnd = visLen;
		}
		prevVisibleCount = visLen;

		if (userKey) {
			const savedLastSeen = readLastSeenAt(currentRoomId, userKey);
			const baselineSeen = Math.max(room.sessionUnreadSince, savedLastSeen);
			if (baselineSeen > 0) {
				const hydrationCutoff =
					nowMs + music.clockOffsetMs - RECENT_CHAT_WINDOW_MS;
				const knownByUid = new Map<string, ChatMessageRecord>();
				for (const m of room.recentMentions) {
					if (m?.msgUid && (m.createdAt || 0) >= hydrationCutoff) {
						knownByUid.set(m.msgUid, m);
					}
				}
				for (const m of msgs) {
					if (m?.msgUid) knownByUid.set(m.msgUid, m);
				}
				const missedMentions = Array.from(knownByUid.values())
					.filter(
						(m) =>
							isDirectToMe(m) &&
							m.createdAt > baselineSeen &&
							m.createdAt >= hydrationCutoff &&
							m.msgUid !== session.targetMessageUid,
					)
					.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
				if (missedMentions.length > 0) {
					unreadMentionUids = missedMentions.map((m) => m.msgUid);
					alertBannerUid = missedMentions[missedMentions.length - 1].msgUid;
				} else {
					unreadMentionUids = [];
					alertBannerUid = null;
				}
			}
		}

		if (resume) {
			void restoreReadingPlace(resume);
		} else if (!session.targetMessageUid && (isFirstHydration || isStickyAtBottom)) {
			void scrollToBottom();
		}
	} else if (hydratedRoomKey === roomHydrationTag) {
		const olderBatch: ChatMessageRecord[] = [];
		const liveIncoming: ChatMessageRecord[] = [];

		for (const m of msgs) {
			if (!seenMessageUids.has(m.msgUid)) {
				seenMessageUids.add(m.msgUid);
				if (m.createdAt >= maxKnownCreatedAt) {
					liveIncoming.push(m);
				} else if (!m.recalledMsgUid) {
					olderBatch.push(m);
				}
			}
		}

		if (olderBatch.length > 0) {
			if (historyScrollAnchor && messageContainer) {
				const anchor = historyScrollAnchor;
				historyScrollAnchor = null;
				measureMountedRows();
				const anchorRowUid =
					activityTimeline.rowByEvent.get(anchor.anchorUid) ?? anchor.anchorUid;
				const anchorIdx = anchorRowUid
					? visMsgs.findIndex((m) => m.msgUid === anchorRowUid)
					: -1;
				if (visLen > VIRTUAL_ENABLE_THRESHOLD || virtualEnabled) {
					virtualEnabled = true;
					if (anchorIdx >= 0) {
						const nextStart = Math.max(0, anchorIdx - WINDOW_HALF_COUNT);
						const nextEnd = Math.min(
							visLen,
							Math.max(
								anchorIdx + WINDOW_HALF_COUNT,
								nextStart + WINDOW_TARGET_COUNT,
							),
						);
						windowStart = nextStart;
						windowEnd = nextEnd;
					} else {
						windowStart = 0;
						windowEnd = Math.min(visLen, WINDOW_TARGET_COUNT);
					}
				} else {
					windowStart = 0;
					windowEnd = visLen;
				}
				const anchorJumpSeq = jumpSeq;
				void tick().then(() => {
					if (
						!messageContainer ||
						room.currentRoom !== currentRoomId ||
						jumpSeq !== anchorJumpSeq
					) {
						return;
					}
					measureMountedRows();
					const anchorEl = anchorRowUid
						? messageContainer.querySelector<HTMLElement>(
								`[data-vrow-uid="${CSS.escape(anchorRowUid)}"]`,
							)
						: null;
					// 只补偿新增内容的高度，保留等待响应期间用户滑过的距离。
					let drift = messageContainer.scrollHeight - anchor.prevScrollHeight;
					if (anchorEl && anchor.anchorOffsetInViewport !== null) {
						const nextOffset =
							anchorEl.getBoundingClientRect().top -
							messageContainer.getBoundingClientRect().top;
						drift =
							nextOffset - anchor.anchorOffsetInViewport +
							messageContainer.scrollTop - scrollDeviation - anchor.prevScrollTop;
					}
					if (anchor.manualClick && anchor.prevScrollTop <= 40 && drift > 120) {
						drift -= 120;
					}
					compensateLayoutDrift(drift);
					// 到达物理顶部后立即腾出可滚动空间，避免手指还在滑却无法继续。
					if (messageContainer.scrollTop <= 2 && scrollDeviation < 0) {
						commitScrollDeviation();
					}
				});
			} else if (visLen > VIRTUAL_ENABLE_THRESHOLD || virtualEnabled) {
				virtualEnabled = true;
				// 断线补齐的消息插在旧列表之后，阅读历史时无需移动窗口。
				const insertedAtStart = olderBatch[0].createdAt <= visMsgs[0]?.createdAt;
				const delta = insertedAtStart || isStickyAtBottom
					? Math.max(0, visLen - prevVisibleCount)
					: 0;
				windowStart = Math.min(visLen, windowStart + delta);
				windowEnd = Math.min(visLen, windowEnd + delta);
			} else {
				windowStart = 0;
				windowEnd = visLen;
			}
			prevVisibleCount = visLen;
		} else if (!room.isLoadingHistory && historyScrollAnchor) {
			historyScrollAnchor = null;
		}

		if (liveIncoming.length > 0) {
			const focused = isChatPaneFocused();
			const isSelfIncoming = (m: ChatMessageRecord): boolean =>
				Boolean(
					session.currentUser &&
						(m.userKey === session.currentUser.userKey ||
							(session.currentUser.isAdmin &&
								(m.isAdmin ||
									m.userKey === "waline:1" ||
									m.userKey === "@lengxiqwq:matrix.lengxiqwq.com" ||
									m.userKey === "matrix:@lengxiqwq:matrix.lengxiqwq.com"))),
				);
			const visibleIncoming = liveIncoming.filter(
				(m) =>
					!isMusicNoticeMessage(m) &&
					(!m.threadRootUid || !loadedMainRootIds.has(m.threadRootUid)) &&
					(activityTimeline.rowByEvent.get(m.msgUid) ?? m.msgUid) === m.msgUid,
			);
			const hasSelfMessage = liveIncoming.some(isSelfIncoming);
			const otherVisibleIncoming = visibleIncoming.filter(
				(m) =>
					!isSelfIncoming(m) &&
					(m.kind === "user" || m.kind === "poll"),
			);

			// 手指按着列表时保留跟底状态，松手后由 handleScrollSettled 对齐。
			const canFollowLive =
				(hasSelfMessage && !isUserTouching) ||
				(followsLayoutAtBottom && canFollowVisiblePane());
			if (!focused && !canFollowLive && otherVisibleIncoming.length > 0) {
				if (!liveUnreadAnchor?.awayWaveActive) {
					liveUnreadAnchor = {
						firstUid: otherVisibleIncoming[0].msgUid,
						firstAt: otherVisibleIncoming[0].createdAt,
						awayWaveActive: true,
					};
					sessionDividerDismissed = true;
					unreadBarDismissed = true;
				}
			}

			const canAutoReadLive =
				focused &&
				canFollowLive &&
				!isUserTouching &&
				!hasUnreadBlockingAutoRead();
			for (const m of liveIncoming) {
				if (m.createdAt > maxKnownCreatedAt) {
					maxKnownCreatedAt = m.createdAt;
				}
				if (isDirectToMe(m)) {
					if (!canAutoReadLive) {
						unreadMentionUids = [...unreadMentionUids, m.msgUid];
						alertBannerUid = m.msgUid;
					}
				}
			}

			if (!virtualEnabled && visLen > VIRTUAL_ENABLE_THRESHOLD) {
				if (canFollowLive) {
					measureMountedRows();
					virtualEnabled = true;
					windowEnd = visLen;
					windowStart = Math.max(0, visLen - WINDOW_TARGET_COUNT);
				} else {
					const target = computeTargetWindowAroundViewport();
					if (target) {
						void shiftWindowWithAnchor(target.start, target.end, true);
					}
				}
			} else if (virtualEnabled) {
				if (canFollowLive) {
					windowEnd = visLen;
					if (windowEnd - windowStart > WINDOW_MAX_COUNT) {
						measureMountedRows();
						windowStart = Math.max(0, windowEnd - WINDOW_TARGET_COUNT);
					}
				} else if (windowEnd >= prevVisibleCount - 2) {
					windowEnd = visLen;
				}
			} else {
				windowStart = 0;
				windowEnd = visLen;
			}
			prevVisibleCount = visLen;

			if (visibleIncoming.length > 0) {
				if (canFollowLive) {
					if (hasSelfMessage) {
						isStickyAtBottom = true;
						reachedBottomByUser = true;
						liveUnreadAnchor = null;
						sessionDividerDismissed = true;
						unreadBarDismissed = true;
						newMessagesWhileScrolled = 0;
						showScrollBottomBtn = false;
					}
					if (!isUserTouching) void scrollToBottom();
				} else {
					const countableIncomingCount = visibleIncoming.filter(
						(m) => m.kind === "user" || m.kind === "poll",
					).length;
					if (countableIncomingCount > 0) {
						isStickyAtBottom = false;
						newMessagesWhileScrolled += countableIncomingCount;
						void tick().then(() => {
							if (getScrollGap() > BOTTOM_SCROLL_TOLERANCE) {
								showScrollBottomBtn = true;
							}
						});
					}
				}
			}
		} else if (olderBatch.length === 0 && visLen !== prevVisibleCount) {
			if (virtualEnabled && visLen <= VIRTUAL_DISABLE_THRESHOLD) {
				virtualEnabled = false;
				windowStart = 0;
				windowEnd = visLen;
			} else if (!virtualEnabled && visLen > VIRTUAL_ENABLE_THRESHOLD) {
				if (isStickyAtBottom) {
					measureMountedRows();
					virtualEnabled = true;
					windowEnd = visLen;
					windowStart = Math.max(0, visLen - WINDOW_TARGET_COUNT);
				} else {
					const target = computeTargetWindowAroundViewport();
					if (target) {
						void shiftWindowWithAnchor(target.start, target.end, true);
					}
				}
			} else if (virtualEnabled) {
				if (isStickyAtBottom) {
					windowEnd = visLen;
					windowStart = Math.max(0, visLen - WINDOW_TARGET_COUNT);
				} else {
					windowEnd = Math.min(
						visLen,
						windowEnd + Math.max(0, visLen - prevVisibleCount),
					);
					windowStart = Math.min(windowStart, windowEnd);
				}
			} else {
				windowStart = 0;
				windowEnd = visLen;
			}
			prevVisibleCount = visLen;
		}
	}
});

let prevIdleAway = false;
$effect(() => {
	const idleNow = session.isIdleAway;
	const justBecameIdle = idleNow && !prevIdleAway;
	prevIdleAway = idleNow;
	if (!justBecameIdle || !room.isRoomReady || liveUnreadAnchor?.awayWaveActive) {
		return;
	}
	if (session.isMobileLayout && followsLayoutAtBottom && isChatPaneVisible()) {
		return;
	}
	// 解决“人走开但没切窗口”的 60 秒黑洞：进入空闲态时回溯最后一次真实交互之后到达的别人新消息，
	// 自动补挂本地未读横杠并停止自动跟底。
	const idleBaselineServerMs = session.lastUserActivityAt + music.clockOffsetMs;
	const recentCutoffServerMs = Date.now() + music.clockOffsetMs - 180_000;
	const cutoff = Math.max(idleBaselineServerMs, recentCutoffServerMs);
	const missedWhileSteppingAway = ungroupedMessages.find(
		(m) =>
			(m.kind === "user" || m.kind === "poll") &&
			m.createdAt > cutoff &&
			!isChatMessageFromCurrentUser(m, session.currentUser),
	);
	if (missedWhileSteppingAway) {
		liveUnreadAnchor = {
			firstUid: missedWhileSteppingAway.msgUid,
			firstAt: missedWhileSteppingAway.createdAt,
			awayWaveActive: true,
		};
		sessionDividerDismissed = true;
		unreadBarDismissed = true;
		isStickyAtBottom = false;
	}
});

$effect(() => {
	const focused = isChatPaneFocused();
	if (!focused) {
		paneFocusedSince = 0;
		checkingHistoryAfterScroll = false;
		clearReadSettleTimer();
		return;
	}
	if (paneFocusedSince <= 0) {
		paneFocusedSince = Date.now();
	}
	void visibleMessages;
	void room.messages;
	void isUnreadDividerInView;
	void hasVisitedUnreadDivider;
	void unreadBarDismissed;
	void isStickyAtBottom;
	void liveUnreadAnchor;
	void room.isLoadingHistory;
	void tick().then(() => {
		if (checkingHistoryAfterScroll && !room.isLoadingHistory) {
			checkingHistoryAfterScroll = false;
			updateHistoryAfterManualScroll();
		} else {
			updateUnreadDividerVisibility();
		}
		markCurrentRoomReadIfReady();
	});
});

$effect(() => {
	const el = topSentinelEl;
	const container = messageContainer;
	if (
		!el ||
		!container ||
		!room.hasMoreHistory ||
		typeof IntersectionObserver === "undefined"
	) {
		return;
	}
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (entry.isIntersecting) {
					maybeTriggerAutoLoadOlderHistory();
				}
			}
		},
		{ root: container, rootMargin: "600px 0px 0px 0px" },
	);
	observer.observe(el);
	return () => observer.disconnect();
});

$effect(() => {
	const userKey = session.currentUser?.userKey || "";
	const isAdmin = Boolean(session.currentUser?.isAdmin);
	const offset = music.clockOffsetMs;
	const serverNow = nowMs + offset;
	if (!userKey || isAdmin) return;

	let earliestExpireLocal = Number.POSITIVE_INFINITY;
	for (const m of renderedMessages) {
		if (m.kind !== "user" || m.userKey !== userKey) continue;
		const expireServer = m.createdAt + RECALL_WINDOW_MS;
		if (expireServer > serverNow) {
			const expireLocal = expireServer - offset;
			if (expireLocal < earliestExpireLocal) {
				earliestExpireLocal = expireLocal;
			}
		}
	}

	if (!Number.isFinite(earliestExpireLocal)) return;
	const waitMs = Math.min(
		60_000,
		Math.max(50, earliestExpireLocal - Date.now() + 30),
	);
	const timer = window.setTimeout(() => {
		onSyncNow();
	}, waitMs);
	return () => window.clearTimeout(timer);
});

$effect(() => {
	const container = messageContainer;
	const markerUid = activeUnreadDividerUid;
	void renderedMessages;
	const divider = markerUid
		? container?.querySelector("[data-unread-divider]")
		: null;
	if (!divider) {
		isUnreadDividerInView = false;
	}
	if (!container || !divider || typeof IntersectionObserver === "undefined") {
		return;
	}
	const observer = new IntersectionObserver(
		() => {
			updateUnreadDividerVisibility();
		},
		{
			root: container,
			rootMargin: "0px 0px 0px 0px",
			threshold: [0, 1],
		},
	);
	observer.observe(divider);
	return () => observer.disconnect();
});

$effect(() => {
	const deepTarget = session.targetMessageUid;
	const deepRoom = room.currentRoom;
	if (!deepTarget || !room.isRoomReady || !messageContainer) return;
	let active = true;
	void tick().then(async () => {
		if (!active) return;
		isLocatingTargetMessage = true;
		await jumpToMessage(deepTarget);
		isLocatingTargetMessage = false;
		if (
			active &&
			room.currentRoom === deepRoom &&
			session.targetMessageUid === deepTarget
		) {
			session.targetMessageUid = "";
		}
	});
	return () => {
		active = false;
	};
});

$effect(() => {
	const container = messageContainer;
	const pending = unreadMentionUids;
	void renderedMessages;
	if (
		!container ||
		pending.length === 0 ||
		typeof IntersectionObserver === "undefined"
	) {
		return;
	}
	const observer = new IntersectionObserver(
		(entries) => {
			const viewed: string[] = [];
			for (const entry of entries) {
				if (entry.isIntersecting) {
					const uid = (entry.target as HTMLElement).dataset.msgUid;
					if (uid) viewed.push(uid);
				}
			}
			if (viewed.length > 0) {
				const viewedSet = new Set(viewed);
				unreadMentionUids = unreadMentionUids.filter(
					(id) => !viewedSet.has(id),
				);
				if (alertBannerUid && viewedSet.has(alertBannerUid)) {
					alertBannerUid = null;
				}
			}
		},
		{ root: container, threshold: 0.5 },
	);

	for (const uid of pending) {
		const el = container.querySelector<HTMLElement>(
			`[data-msg-uid="${CSS.escape(uid)}"]`,
		);
		if (el) observer.observe(el);
	}

	return () => observer.disconnect();
});
</script>

{#snippet historyJumpSpinner()}
  <svg class="w-3.5 h-3.5 shrink-0 text-[var(--primary)] motion-safe:animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
    <circle class="opacity-25" cx="12" cy="12" r="10" />
    <path stroke-linecap="round" d="M12 2a10 10 0 0 1 10 10" />
  </svg>
{/snippet}

<!-- 消息展示流区域（含悬浮 切歌投票 / @你 / 未读定位 横幅） -->
<div class="chat-messages-stream-layer relative flex-1 min-h-0 flex flex-col">
  {#if skipVoteBanner || queueVoteBanners.length > 0 || activeAlertMessage || showUnreadJumpBar || isLocatingTargetMessage}
    <div class="chat-floating-alerts-stack">
      {#if skipVoteBanner}
        <div class="chat-mention-floating-bar" role="status" aria-live="polite">
          <div class="flex-1 min-w-0 flex items-center gap-2">
            <svg class="w-3.5 h-3.5 text-[var(--primary)] shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
            </svg>
            <span class="font-bold text-[var(--chat-accent-text)] shrink-0 truncate max-w-32">
              {skipVoteBanner.voterLabel}
            </span>
            <span class="truncate text-[var(--deep-text)] dark:text-white/85">
              申请切歌：《{skipVoteBanner.title}》（{skipVoteBanner.voteCount}/{skipVoteBanner.voteThreshold}）
            </span>
          </div>
          {#if music.isSkippingTrack}
            <button
              type="button"
              disabled
              class="chat-mention-jump-pill opacity-80 border-none cursor-wait shrink-0 flex items-center gap-1.5"
            >
              <svg class="w-3.5 h-3.5 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
                <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
              </svg>
              <span>切歌中...</span>
            </button>
          {:else if skipVoteBanner.hasVotedSkip}
            <ChatTooltip text="取消切歌申请" position="bottom" align="right">
              <button
                type="button"
                class="chat-mention-jump-pill opacity-90 hover:opacity-100 border-none cursor-pointer shrink-0"
                onclick={() => engine.voteSkip()}
              >
                取消
              </button>
            </ChatTooltip>
          {:else}
            <ChatTooltip text="同意切歌" position="bottom" align="right">
              <button
                type="button"
                class="chat-mention-jump-pill border-none cursor-pointer shrink-0 active:scale-95"
                onclick={() => {
                  if (skipVoteBanner.canDirectSkip) {
                    engine.skipTrack();
                  } else {
                    engine.voteSkip();
                  }
                }}
              >
                同意
              </button>
            </ChatTooltip>
          {/if}
        </div>
      {/if}

      {#each queueVoteBanners as qBanner (qBanner.uid)}
        <div class="chat-mention-floating-bar" role="status" aria-live="polite">
          <div class="flex-1 min-w-0 flex items-center gap-2">
            <svg class="w-3.5 h-3.5 text-[var(--primary)] shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
            </svg>
            <span class="font-bold text-[var(--chat-accent-text)] shrink-0 truncate max-w-32">
              {qBanner.voterLabel}
            </span>
            <span class="truncate text-[var(--deep-text)] dark:text-white/85">
              申请切到：《{qBanner.title}》（{qBanner.voteCount}/{qBanner.voteThreshold}）
            </span>
          </div>
          {#if music.isSkippingTrack}
            <button
              type="button"
              disabled
              class="chat-mention-jump-pill opacity-80 border-none cursor-wait shrink-0 flex items-center gap-1.5"
            >
              <svg class="w-3.5 h-3.5 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
                <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
              </svg>
              <span>切歌中...</span>
            </button>
          {:else if qBanner.hasVoted}
            <ChatTooltip text="取消切歌申请" position="bottom" align="right">
              <button
                type="button"
                class="chat-mention-jump-pill opacity-90 hover:opacity-100 border-none cursor-pointer shrink-0"
                onclick={() => engine.playQueued(qBanner.uid)}
              >
                取消
              </button>
            </ChatTooltip>
          {:else}
            <ChatTooltip text="同意切到该歌曲" position="bottom" align="right">
              <button
                type="button"
                class="chat-mention-jump-pill border-none cursor-pointer shrink-0 active:scale-95"
                onclick={() => engine.playQueued(qBanner.uid)}
              >
                同意
              </button>
            </ChatTooltip>
          {/if}
        </div>
      {/each}

{#snippet floatingBarCloseIcon()}
  <svg class="w-4 h-4 md:w-3.5 md:h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
{/snippet}

      {#if activeAlertMessage}
        <div class="chat-mention-floating-bar" role="status" aria-live="polite">
          <button
            type="button"
            class="flex-1 min-w-0 flex items-center gap-2 text-left bg-transparent border-none p-0 cursor-pointer text-inherit"
            onclick={() => void jumpToMessage(activeAlertMessage.msgUid)}
          >
            <span class="w-2 h-2 rounded-full bg-[var(--primary)] shrink-0 animate-pulse"></span>
            <span class="font-bold text-[var(--chat-accent-text)] shrink-0">
              {activeAlertMessage.name} {isReplyToMe(activeAlertMessage) ? "回复了你" : "提到了你"}
            </span>
            <span class="truncate text-[var(--deep-text)] dark:text-white/85">
              {activeAlertMessage.content || "[图片消息]"}
            </span>
            <span class="chat-mention-jump-pill shrink-0">
              {unreadMentionUids.length > 1 ? `立即查看 (${unreadMentionUids.length})` : "一键跳转 →"}
            </span>
          </button>
          <button
            type="button"
            class="w-7 h-7 md:w-6 md:h-6 -mr-1 md:mr-0 rounded-full flex items-center justify-center border-none bg-transparent text-[var(--chat-meta-color)] hover:text-[var(--deep-text)] hover:bg-black/5 dark:hover:bg-white/10 active:bg-black/8 dark:active:bg-white/15 cursor-pointer shrink-0 transition-colors"
            aria-label="关闭提醒"
            onclick={dismissAlertBanner}
          >
            {@render floatingBarCloseIcon()}
          </button>
        </div>
      {/if}

      {#if isLocatingTargetMessage}
        <div class="chat-mention-floating-bar chat-unread-floating-bar" role="status" aria-live="polite">
          <div class="flex-1 min-w-0 flex items-center gap-2 text-[var(--deep-text)] dark:text-white/90 text-xs py-0.5">
            <svg class="w-3.5 h-3.5 animate-spin text-[var(--primary)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor"></circle>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
            </svg>
            <span class="font-medium truncate">正在追溯历史记录，定位目标消息...</span>
          </div>
        </div>
      {/if}

      {#if showUnreadJumpBar}
        <div class="chat-mention-floating-bar chat-unread-floating-bar" role="status" aria-live="polite">
          <button
            type="button"
            aria-busy={isJumpingToUnread}
            disabled={isJumpingToUnread}
            class="flex-1 min-w-0 flex items-center gap-2 text-left bg-transparent border-none p-0 cursor-pointer text-inherit disabled:opacity-60"
            onclick={handleJumpToUnread}
          >
            <svg class="w-3.5 h-3.5 text-[var(--primary)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="17 11 12 6 7 11" />
              <polyline points="17 18 12 13 7 18" />
            </svg>
            <span class="font-semibold text-[var(--deep-text)] dark:text-white/90 truncate">
              离开期间有 {unreadBadgeCount} 条未读消息 ({formatUnreadTime(room.sessionUnreadSince)})
            </span>
            <span class="chat-mention-jump-pill shrink-0">
              {#if isJumpingToUnread}
                <span class="inline-flex items-center gap-1.5">
                  {@render historyJumpSpinner()}
                  正在定位…
                </span>
              {:else}
                回到上次阅读位置 ↑
              {/if}
            </span>
          </button>
          <button
            type="button"
            class="w-7 h-7 md:w-6 md:h-6 -mr-1 md:mr-0 rounded-full flex items-center justify-center border-none bg-transparent text-[var(--chat-meta-color)] hover:text-[var(--deep-text)] hover:bg-black/5 dark:hover:bg-white/10 active:bg-black/8 dark:active:bg-white/15 cursor-pointer shrink-0 transition-colors"
            aria-label="忽略未读提示"
            onclick={dismissUnreadBar}
          >
            {@render floatingBarCloseIcon()}
          </button>
        </div>
      {/if}
    </div>
  {/if}

  <div
    bind:this={messageContainer}
    data-chat-message-scroll
    style:overscroll-behavior-y={nearHistoryTop && !followsLayoutAtBottom ? "none" : undefined}
    data-chat-pinned-bottom={followsLayoutAtBottom ? "" : undefined}
    data-chat-virtualized={virtualEnabled ? "" : undefined}
    onscroll={handleMessageScroll}
    oncontextmenu={(e) => {
      if (
        window.matchMedia("(width < 768px), (pointer: coarse)").matches &&
        e.target instanceof Element &&
        !e.target.closest("a, input, textarea, [contenteditable], [data-chat-image], .chat-bubble")
      ) {
        e.preventDefault();
      }
    }}
    class="flex-1 custom-scrollbar min-h-0"
  >
    <div
      bind:this={messageContentEl}
      class="chat-message-content min-h-full flex flex-col"
    >
      {#if room.hasMoreHistory}
        <div class="flex justify-center py-1.5" bind:this={topSentinelEl}>
          {#if room.isLoadingHistory}
            <div class="flex items-center gap-2 text-xs text-[var(--chat-meta-color)] font-medium py-1 px-3 rounded-full bg-black/5 dark:bg-white/5 animate-pulse">
              <svg class="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
              </svg>
              <span>正在加载更早的消息...</span>
            </div>
          {:else}
            <button
              type="button"
              class="chat-history-expand-btn text-xs py-1 px-3 rounded-full opacity-75 hover:opacity-100 transition-opacity"
              onclick={() => void triggerAutoLoadOlderHistory(true)}
            >
              ↑ 加载更早历史
            </button>
          {/if}
        </div>
      {:else if room.messages.length > 0}
        <div class="flex items-center justify-center gap-2 py-3 text-[11px] text-[var(--chat-meta-color)] select-none opacity-60">
          <span class="w-8 h-px bg-current opacity-30"></span>
          <span>已经到达消息的最开端</span>
          <span class="w-8 h-px bg-current opacity-30"></span>
        </div>
      {/if}

      {#if visibleMessages.length === 0}
        <div class="flex-1 flex flex-col items-center justify-center text-center py-8 text-xs text-[var(--chat-meta-color)]">
          <p class="m-0">房间暂时很安静，发条消息开启话题吧~</p>
        </div>
      {:else}
        {#if renderedWindow.topSpacerPx > 0}
          <div style="height: {renderedWindow.topSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
        {/if}
        <div bind:this={windowTopMarkerEl} aria-hidden="true"></div>
        {#each renderedMessages as msg (msg.msgUid)}
          {@const activity = activityTimeline.groups.get(msg.msgUid)}
          {@const activityOpen = activity?.some((event) => expandedActivity.has(event.msgUid)) ?? false}
          {@const isSelf = isChatMessageFromCurrentUser(msg, session.currentUser)}
          {@const isGrouped = groupedState.continuations.has(msg.msgUid)}
          {@const showTime = !groupedState.hasNextInGroup.has(msg.msgUid)}
          {@const canRecall = Boolean(
            session.currentUser &&
              msg.kind === "user" &&
              (isCurrentUserAdmin ||
                (isSelf && serverNowMs - msg.createdAt <= RECALL_WINDOW_MS)),
          )}
          {@const canEdit = Boolean(
            session.currentUser &&
              msg.kind === "user" &&
              (isCurrentUserAdmin ||
                (isSelf && serverNowMs - msg.createdAt <= 15 * 60 * 1000)),
          )}
          {@const canDelete = Boolean(
            session.currentUser &&
              msg.kind === "user" &&
              isCurrentUserAdmin &&
              room.currentRoom !== "interconnect",
          )}
          <div class="chat-message-row {isGrouped ? 'chat-message-row--grouped' : ''}" data-vrow-uid={msg.msgUid}>
            {#if hasHistoryDivider(msg.msgUid)}
              <div
                data-unread-divider=""
                class="chat-unread-divider {(sessionDividerUid === msg.msgUid && highlightUnreadDivider) || (awayDividerUid === msg.msgUid && highlightedMsgUid === msg.msgUid) ? 'highlight' : ''}"
                role="separator"
              >
                <span class="chat-unread-divider-line"></span>
                <span class="chat-unread-divider-pill">
                  <span class="chat-unread-divider-label">
                    {awayDividerUid === msg.msgUid ? "以下为未读消息" : `上次 ${formatUnreadTime(room.sessionUnreadSince)} 阅读到这里`}
                  </span>
                  <button
                    type="button"
                    class="chat-unread-divider-dismiss"
                    aria-label="清除未读分割线"
                    onclick={clearUnreadDivider}
                  >
                    <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </span>
                <span class="chat-unread-divider-line"></span>
              </div>
            {/if}
            {#if activity && activity.length > 1}
              {@const summaries = activitySummaryMap.get(msg.msgUid) ?? []}
              <div class="chat-room-activity">
                <button
                  type="button"
                  class="chat-room-activity-toggle"
                  aria-expanded={activityOpen}
                  aria-controls={"room-activity-" + msg.msgUid}
                  onclick={() => toggleRoomActivity(activity, !activityOpen)}
                >
                  <span>
                    {#each summaries as summary, index (summary.event.msgUid)}
                      {#if index > 0}；{/if}<span>{#if summary.actorName}<span class="chat-room-activity-avatar" aria-hidden="true"><ChatAvatar
                        src={userProfileMap.get(summary.event.userKey)?.avatar ||
                          userProfileMap.get(summary.event.userKey.startsWith("matrix:") ? summary.event.userKey.slice(7) : `matrix:${summary.event.userKey}`)?.avatar ||
                          summary.event.avatar}
                        name={summary.actorName}
                        size="2xs"
                        lazy
                      /></span>{/if}{summary.text}</span>
                    {/each}
                  </span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
                <ul id={"room-activity-" + msg.msgUid} class="chat-room-activity-list" hidden={!activityOpen}>
                  {#if activityOpen}
                    {#each activity as event (event.msgUid)}
                      <li data-system-msg-uid={event.msgUid} class:chat-msg-jump-highlight={highlightedMsgUid === event.msgUid}>
                        <ChatMessage
                          message={event}
                          isSelf={false}
                          {isInterconnectRoom}
                          interconnectSites={engine.effectiveInterconnectSites}
                          stickerMap={room.stickerMap}
                          {userProfileMap}
                          onOpenUserProfile={handleMsgOpenUserProfile}
                        />
                        <time datetime={new Date(event.createdAt).toISOString()}>
                          {formatChatMessageTime(event.createdAt, nowMs)}
                        </time>
                      </li>
                    {/each}
                  {/if}
                </ul>
              </div>
            {:else}
              <div
                data-system-msg-uid={msg.kind === "system" ? msg.msgUid : undefined}
                class:chat-msg-jump-highlight={msg.kind === "system" && highlightedMsgUid === msg.msgUid}
              >
                <ChatMessage
                  message={msg}
                  isSelf={isSelf}
                  grouped={isGrouped}
                  hasNextInGroup={!showTime}
                  showTime={showTime}
                  isMentionedMe={isMentionedToMe(msg)}
                  isHighlighted={highlightedMsgUid === msg.msgUid}
                  isThreadActive={Boolean(
                    session.inspectorPlacement === "split" &&
                      session.activeThreadRootUid &&
                      (msg.msgUid === session.activeThreadRootUid ||
                        (msg.matrixEventId &&
                          msg.matrixEventId === session.activeThreadRootUid)),
                  )}
                  currentUserKey={session.currentUser?.userKey}
                  isAdmin={isCurrentUserAdmin}
                  isPinned={pinnedUidSet.has(msg.msgUid)}
                  isInterconnectRoom={isInterconnectRoom}
                  threadSummary={getThreadSummaryForMessage(msg)}
                  orphanThreadRootUid={msg.threadRootUid && !loadedMainRootIds.has(msg.threadRootUid) ? msg.threadRootUid : ""}
                  canRecall={canRecall}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  stickerMap={room.stickerMap}
                  stickerPacks={room.stickerPacks}
                  chatServerUrl={config.normalizedChatServer}
                  interconnectSites={engine.effectiveInterconnectSites}
                  userNameMap={userNameMap}
                  userProfileMap={userProfileMap}
                  readReceipts={room.readReceipts[msg.msgUid] ?? EMPTY_READ_RECEIPTS}
                  onRecall={handleMsgRecall}
                  onDelete={handleMsgDelete}
                  onReply={msg.kind === "user" ? onStartReply : undefined}
                  onOpenThread={msg.kind === "user" ? onOpenThread : undefined}
                  onCloseThread={() => session.closeInspector()}
                  onOpenThreadByUid={handleMsgOpenThreadByUid}
                  onViewSource={onViewSource}
                  onEdit={onStartEdit}
                  onPin={handleMsgPin}
                  onReaction={handleMsgReaction}
                  onVotePoll={handleMsgVotePoll}
                  musicState={msg.content.includes(LX_MUSIC_SHARE_TAG) ? music.musicState : null}
                  playlistAuth={session.currentAuth}
                  onEnqueueTrack={handleMsgEnqueueTrack}
                  onRequireAuth={handleMsgRequireAuth}
                  onFavoriteChanged={handleMsgFavoriteChanged}
                  onNotify={handleMsgNotify}
                  onEndPoll={handleMsgEndPoll}
                  onJumpToMessage={handleMsgJumpToMessage}
                  jumpingToMessageUid={timelineJump?.uid}
                  onOpenUserProfile={handleMsgOpenUserProfile}
                  onMention={handleMsgMention}
                  onOpenMobileActions={onOpenMobileActions}
                />
              </div>
            {/if}
          </div>
        {/each}
        <div bind:this={windowBottomMarkerEl} aria-hidden="true"></div>
        {#if renderedWindow.bottomSpacerPx > 0}
          <div style="height: {renderedWindow.bottomSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
        {/if}
      {/if}
    </div>
  </div>

  {#if showScrollBottomBtn}
    <div class="chat-scroll-bottom-wrap">
      <button
        type="button"
        class="chat-scroll-bottom-btn"
        aria-label="滚动到底部最新消息"
        onpointerdown={(event) => {
          if (event.pointerType !== "touch" || !event.isPrimary) return;
          stopMomentumScroll(messageContainer);
        }}
        onpointerup={(event) => {
          // 惯性滚动时浏览器可能吞掉 click；结合矩形容差避免按下缩放误判滑出。
          if (event.pointerType !== "touch" || !event.isPrimary) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const slop = 8;
          const inside =
            event.clientX >= rect.left - slop &&
            event.clientX <= rect.right + slop &&
            event.clientY >= rect.top - slop &&
            event.clientY <= rect.bottom + slop;
          if (inside) {
            lastTouchReturnAt = performance.now();
            returnToLatest();
          }
        }}
        onclick={() => {
          if (performance.now() - lastTouchReturnAt < 400) return;
          returnToLatest();
        }}
      >
        <svg class="w-3.5 h-3.5 text-[var(--primary)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span>
          {newMessagesWhileScrolled > 0
            ? `回到底部 (${newMessagesWhileScrolled} 条新消息)`
            : "回到底部"}
        </span>
      </button>
    </div>
  {/if}
</div>
