<script module lang="ts">
import type { ChatDraft } from "../chatMentions";
import type { ImageAttachment } from "../chatTypes";
import {
	createScopedAttachmentCache,
	type PendingAttachmentEntry,
	purgeOwnedEntriesFromMap,
	registerOwnerScopedCleanup,
} from "./chatDraftScope";

type PendingImageSourceEntry = { file: File; prefer: "waline" | "chat" };

interface ThreadComposerDraftEntry {
	draft: ChatDraft;
	pendingImages: PendingAttachmentEntry<ImageAttachment>[];
	pendingImageSources: Map<string, PendingImageSourceEntry>;
}

const threadComposerDrafts = new Map<string, ThreadComposerDraftEntry>();
const roomAttachmentDrafts = createScopedAttachmentCache<
	PendingAttachmentEntry<ImageAttachment>,
	PendingImageSourceEntry
>();
registerOwnerScopedCleanup((ownerKey) => {
	purgeOwnedEntriesFromMap(threadComposerDrafts, ownerKey);
	roomAttachmentDrafts.purgeOwner(ownerKey);
});

type ChatShareModalComponent =
	typeof import("../ChatShareModal.svelte").default;
let cachedShareModalComp: ChatShareModalComponent | null = null;
let cachedPreloadShareData: (() => void) | null = null;
let inflightShareModalImport: Promise<ChatShareModalComponent> | null = null;
</script>

<script lang="ts">
import { onMount, tick, untrack } from "svelte";
import ChatAvatar from "../ChatAvatar.svelte";
import ChatMarkdownContent from "../ChatMarkdownContent.svelte";
import ChatStickerPicker from "../ChatStickerPicker.svelte";
import ChatTooltip from "../ChatTooltip.svelte";
import {
	saveDevPanelWallpaperPreview,
	trackBgImgAspectRatio,
} from "../chatAppearance";
import { positionChatFloating } from "../chatFloating";
import {
	type ChatImageQuality,
	formatChatFileSize,
	loadChatImageQuality,
	prepareChatImageForSend,
	saveChatImageQuality,
} from "../chatImageCompress";
import {
	deleteChatMentionBeforeCaret,
	getChatMentionQuery,
	insertChatMention,
	readChatComposer,
	trimChatDraft,
	writeChatComposer,
} from "../chatMentions";
import type {
	ChatMentionCandidate,
	ChatMentionEntity,
	ChatMessageRecord,
} from "../chatTypes";
import { preloadLottieData } from "../LottieSticker.svelte";
import {
	isExternalMatrixIdentity,
	resolveExternalOrigin,
	stripSiteSuffix,
} from "../services/identity";
import { uploadChatImage, uploadChatMedia } from "../services/upload";
import {
	formatChatReplyPreview,
	getChatAttachmentKind,
	getChatAttachmentLabel,
	LOTTIE_SPRITE_URL,
} from "../stickerLoader";
import { useChat } from "../stores/chatContext.svelte";
import {
	advanceTextDraftRevision,
	assertAttachmentsMatchScope,
	buildActiveAttachmentScopeTag,
	buildComposerScopeKey,
	buildThreadScopeKey,
	type ChatComposerMutationSnapshot,
	type ChatComposerScope,
	type ClearScopedRoomDraftOptions,
	type ComposerThreadContextSnapshot,
	clearScopedPreservedRoomDraft,
	clearScopedRoomDraft,
	createPendingAttachmentLocalId,
	createTextDraftRevisionState,
	hasComposerDraftContent,
	hasEffectiveChatDraftText,
	type InflightSendBatch,
	isComposerMutationSnapshotCurrent,
	mergeRecoveryDraftWithExisting,
	normalizeChatDraftOwnerKey,
	purgeAllOwnerScopedCaches,
	readScopedRoomDraftRecord,
	reconcilePostSendComposerState,
	resolveComposerAnonymousRecoveryBanner,
	resolveComposerScopeTransition,
	resolveSameRoomLoginDraftRecordClaim,
	shouldCancelInflightSendBatch,
	shouldClearPreservedDraftAfterSend,
	syncTextDraftSignatureWithoutBump,
	validateInflightSendBatch,
	writeScopedRoomDraft,
	writeScopedRoomDraftWithPreserved,
} from "./chatDraftScope";
import { formatCandidateMentionName, formatOfflineTime } from "./windowHelpers";

interface Props {
	mergedMentionCandidates: ChatMentionCandidate[];
	localSiteName?: string;
	replyingTo: ChatMessageRecord | null;
	editingMessage: ChatMessageRecord | null;
	threadRootUid?: string;
	threadRoomId?: string;
	onClearReply: () => void;
	onClearEdit: () => void;
	onDidSend?: () => void;
	onResetOuterDrag?: () => void;
}

const {
	mergedMentionCandidates,
	localSiteName = "",
	replyingTo,
	editingMessage,
	threadRootUid = "",
	threadRoomId = "",
	onClearReply,
	onClearEdit,
	onDidSend,
	onResetOuterDrag,
}: Props = $props();

const { config, theme, session, room, engine } = useChat();

let inputEl: HTMLDivElement | null = $state(null);
let mediaFileInputEl: HTMLInputElement | null = $state(null);
let galleryFileInputEl: HTMLInputElement | null = $state(null);
let dockEl: HTMLDivElement | null = $state(null);
let shareTriggerEl = $state<HTMLButtonElement | null>(null);

let inputText = $state("");
let inputMentionEntities = $state<ChatMentionEntity[]>([]);
let isInputEmpty = $state(true);
let hasCoarsePointer = $state(false);
let hasAnyCoarsePointer = $state(false);
let pendingImages = $state<PendingAttachmentEntry<ImageAttachment>[]>([]);
let activeImageUploadCount = $state(0);
let activeMediaUploadCount = $state(0);
const isUploadingImage = $derived(activeImageUploadCount > 0);
const isUploadingMedia = $derived(activeMediaUploadCount > 0);
let isSendingAttachments = $state(false);
let isPreviewingMarkdown = $state(false);
let isAndroidDevice = $state(false);
let uploadError = $state("");
let uploadNote = $state("");
let imageQuality = $state<ChatImageQuality>("compressed");
let inputDragActive = $state(false);
let activePopover = $state<"none" | "emoji" | "share">("none");
let composerPickerMounted = $state(false);
let sharePopoverMounted = $state(false);
let ChatShareModalComp = $state<ChatShareModalComponent | null>(
	cachedShareModalComp,
);
let shareModalLoadError = $state(false);
let mentionMenuOpen = $state(false);
let mentionQuery = $state("");
let mentionActiveIndex = $state(-1);

let typingTimer: ReturnType<typeof setTimeout> | null = null;
let lastTypingSentAt = 0;
let composerEpoch = 0;
let sendUploadSeq = 0;
let inflightSendBatch: InflightSendBatch | null = null;
let textDraftRevisionState = createTextDraftRevisionState();
let inputDragCounter = 0;
let mentionSavedRange: Range | null = null;
let emojiRange: Range | null = null;
let lastMentionSeq = 0;
let isComposing = false;
let lastCompositionEndAt = 0;
let pendingImageSources = new Map<string, PendingImageSourceEntry>();
let pendingAttachmentsScopeTag: string | null = null;

const activeUserKey = $derived(
	normalizeChatDraftOwnerKey(session.currentUser?.userKey),
);
const isThreadMode = $derived(Boolean(threadRootUid));
const effectiveRoomId = $derived(threadRoomId || room.currentRoom);
const isSoftKeyboardDevice = $derived(
	hasCoarsePointer || (session.isMobileLayout && hasAnyCoarsePointer),
);

const hasPendingImage = $derived(
	pendingImages.some((entry) => entry.attachment.type === "image"),
);

const matchingAnonymousRecovery = $derived.by(() =>
	session.findMatchingAnonymousRecovery(
		activeUserKey,
		effectiveRoomId,
		threadRootUid,
	),
);

const fallbackActiveThreadCandidates = $derived.by<
	ComposerThreadContextSnapshot[]
>(() => {
	if (isThreadMode) return [];
	const route = session.activeThreadRoute;
	if (!route) return [];
	const candidates: ComposerThreadContextSnapshot[] = [];
	const addCandidate = (uid?: string | null) => {
		const clean = (uid || "").trim();
		if (clean && !candidates.some((item) => item.threadRootUid === clean)) {
			candidates.push({ roomId: route.roomId, threadRootUid: clean });
		}
	};
	addCandidate(route.rootUid);
	addCandidate(route.initialRoot?.msgUid);
	const roomPool =
		room.currentRoom === route.roomId
			? room.messages
			: (room.roomMessageCache.get(route.roomId) ?? []);
	const matchedRoomMsg = roomPool.find(
		(m) => m.msgUid === route.rootUid || m.matrixEventId === route.rootUid,
	);
	addCandidate(matchedRoomMsg?.msgUid);
	return candidates;
});

const resolvedAnonymousRecoveryBanner = $derived.by(() =>
	resolveComposerAnonymousRecoveryBanner({
		activeUserKey,
		isThreadMode,
		centerViewMode: session.centerViewMode,
		inspectorPlacement: session.inspectorPlacement,
		matchingEntry: matchingAnonymousRecovery,
		sessionEntry: session.anonymousRecoveryEntry,
		activeThreadComposerContext: session.activeThreadComposerContext,
		fallbackActiveThreadCandidates,
	}),
);

const activeAnonymousRecovery = $derived(
	resolvedAnonymousRecoveryBanner?.entry ?? null,
);

const isAnonymousRecoveryInOriginContext = $derived(
	Boolean(resolvedAnonymousRecoveryBanner?.isOriginContext),
);

const hasExistingInputDraft = $derived(
	inputText.trim().length > 0 || inputMentionEntities.length > 0,
);

const inputBgUrl = $derived(
	!isThreadMode && theme.panelBgReady ? theme.effectivePanelBgUrls.input : "",
);

const filteredMentionCandidates = $derived.by<ChatMentionCandidate[]>(() => {
	const q = mentionQuery.trim().toLowerCase();
	if (!q) return mergedMentionCandidates;
	return mergedMentionCandidates.filter((c) => {
		if (c.userKey === "room") {
			return (
				"room".includes(q) ||
				"all".includes(q) ||
				"全体成员".includes(q) ||
				"所有人".includes(q)
			);
		}
		return (
			formatCandidateMentionName(c).toLowerCase().includes(q) ||
			c.userKey.toLowerCase().includes(q)
		);
	});
});

const repeatedMentionLabels = $derived.by(() => {
	const seen = new Set<string>();
	const repeated = new Set<string>();
	for (const candidate of filteredMentionCandidates) {
		const label = formatCandidateMentionName(candidate);
		if (seen.has(label)) repeated.add(label);
		seen.add(label);
	}
	return repeated;
});

const displayTypingUsers = $derived.by<string[]>(() => {
	if (isThreadMode) return [];
	const myName = session.currentUser?.name?.trim();
	return (room.typingUsers || []).filter(
		(name) => name && name.trim() !== myName,
	);
});

const typingDisplayText = $derived.by<string>(() => {
	const count = displayTypingUsers.length;
	if (count === 0) return "";
	if (count === 1) return `${displayTypingUsers[0]} 正在输入...`;
	if (count === 2) {
		return `${displayTypingUsers[0]}、${displayTypingUsers[1]} 正在输入...`;
	}
	return `${count} 人正在输入...`;
});

function captureComposerMutationSnapshot(): ChatComposerMutationSnapshot {
	return {
		epoch: composerEpoch,
		ownerKey: activeUserKey,
		roomId: effectiveRoomId,
		threadUid: threadRootUid,
	};
}

function isMutationSnapshotCurrent(
	snapshot: ChatComposerMutationSnapshot,
): boolean {
	return isComposerMutationSnapshotCurrent(
		snapshot,
		captureComposerMutationSnapshot(),
	);
}

function applyLoadedDraft(draft: ChatDraft): void {
	if (!inputEl) return;
	emojiRange = null;
	mentionSavedRange = null;
	mentionMenuOpen = false;
	mentionQuery = "";
	mentionActiveIndex = -1;
	writeChatComposer(inputEl, draft);
	const synced = readChatComposer(inputEl);
	inputText = synced.content;
	inputMentionEntities = synced.mentionEntities;
	textDraftRevisionState = syncTextDraftSignatureWithoutBump(
		textDraftRevisionState,
		synced,
	);
	const hasPills = inputEl.querySelector(".chat-mention-pill") !== null;
	const isVisuallyEmpty = !hasPills && inputText.length === 0;
	isInputEmpty = isVisuallyEmpty;
	if (isVisuallyEmpty) {
		inputEl.dataset.empty = "true";
	} else {
		delete inputEl.dataset.empty;
	}
}

function syncSavedDraftRecoveryFromStorage(
	ownerKey: string,
	rId: string,
	preservedDraft: ChatDraft | null,
): void {
	if (!ownerKey || !rId) return;
	if (preservedDraft) {
		session.stashAnonymousRecovery({
			content: preservedDraft.content,
			mentionEntities: preservedDraft.mentionEntities,
			originRoomId: rId,
			originThreadUid: "",
			sessionOwnerKey: ownerKey,
			source: "saved-draft",
		});
		return;
	}
	if (session.hasUnresolvedSavedDraftRecovery(ownerKey, rId, "")) {
		session.clearAnonymousRecoveryContext(ownerKey, rId, "", {
			source: "saved-draft",
		});
	}
}

function saveRoomDraft(ownerKey: string, rId: string, draft: ChatDraft): void {
	if (typeof window === "undefined" || !rId || editingMessage) return;
	writeScopedRoomDraft(ownerKey, rId, draft);
}

function loadRoomDraft(
	ownerKey: string,
	rId: string,
	ignoreEditingGuard = false,
): void {
	if (typeof window === "undefined" || !rId) return;
	const savedRecord = readScopedRoomDraftRecord(ownerKey, rId);
	if (savedRecord.draft) {
		applyLoadedDraft(savedRecord.draft);
	} else if (inputEl && (ignoreEditingGuard || !editingMessage)) {
		clearInput();
	}
	syncSavedDraftRecoveryFromStorage(ownerKey, rId, savedRecord.preservedDraft);
}

function clearRoomDraft(
	ownerKey: string,
	rId: string,
	options?: ClearScopedRoomDraftOptions,
): void {
	if (typeof window === "undefined" || !rId) return;
	clearScopedRoomDraft(ownerKey, rId, undefined, options);
}

export function focusInput(toEnd = true): void {
	if (!inputEl) return;
	inputEl.focus();
	if (toEnd) {
		const sel = window.getSelection();
		if (sel) {
			const range = document.createRange();
			range.selectNodeContents(inputEl);
			range.collapse(false);
			sel.removeAllRanges();
			sel.addRange(range);
		}
	}
}

export function insertMention(name: string, userKey?: string): void {
	if (!inputEl) return;
	if (userKey) {
		const candidate = mergedMentionCandidates.find(
			(member) => member.userKey === userKey,
		);
		const label = formatCandidateMentionName(
			candidate ?? { name, userKey },
		);
		insertChatMention(inputEl, label, userKey);
		syncInputState();
		return;
	}
	const clean = name.trim();
	if (!clean) return;
	insertChatMention(inputEl, clean, clean);
	syncInputState();
}

function placeCaretAfter(node: Node): void {
	const sel = window.getSelection();
	if (!sel) return;
	const range = document.createRange();
	range.setStartAfter(node);
	range.collapse(true);
	sel.removeAllRanges();
	sel.addRange(range);
}

function syncCurrentRoomAttachmentsCache(
	ownerKey: string = activeUserKey,
	scopeRoomId: string = effectiveRoomId,
	scopeThreadUid: string = threadRootUid,
): void {
	if (pendingImages.length > 0) {
		pendingAttachmentsScopeTag = buildActiveAttachmentScopeTag(
			ownerKey,
			scopeRoomId,
			scopeThreadUid,
		);
	} else {
		pendingAttachmentsScopeTag = null;
	}
	if (scopeThreadUid) return;
	const scopeKey = buildComposerScopeKey(ownerKey, scopeRoomId, "");
	if (!scopeKey) return;
	if (pendingImages.length > 0) {
		roomAttachmentDrafts.save(scopeKey, pendingImages, pendingImageSources);
	} else {
		roomAttachmentDrafts.clear(scopeKey);
	}
}

function restoreScopeAttachmentsOnly(
	ownerKey: string,
	scopeRoomId: string,
	scopeThreadUid: string,
): ThreadComposerDraftEntry | undefined {
	if (scopeThreadUid) {
		const scopeKey = buildThreadScopeKey(ownerKey, scopeRoomId, scopeThreadUid);
		const cached = scopeKey ? threadComposerDrafts.get(scopeKey) : undefined;
		if (cached && cached.pendingImages.length > 0) {
			pendingImages = [...cached.pendingImages];
			pendingImageSources = new Map(cached.pendingImageSources);
			pendingAttachmentsScopeTag = buildActiveAttachmentScopeTag(
				ownerKey,
				scopeRoomId,
				scopeThreadUid,
			);
			uploadNote = describePendingImages();
			uploadError = "";
		} else {
			pendingImages = [];
			pendingImageSources = new Map();
			pendingAttachmentsScopeTag = null;
			uploadNote = "";
			uploadError = "";
		}
		return cached;
	}

	const roomScopeKey = buildComposerScopeKey(ownerKey, scopeRoomId, "");
	const cachedRoomAttachments = roomAttachmentDrafts.load(roomScopeKey);
	if (cachedRoomAttachments && cachedRoomAttachments.pendingImages.length > 0) {
		pendingImages = [...cachedRoomAttachments.pendingImages];
		pendingImageSources = new Map(cachedRoomAttachments.pendingImageSources);
		pendingAttachmentsScopeTag = buildActiveAttachmentScopeTag(
			ownerKey,
			scopeRoomId,
			"",
		);
		uploadNote = describePendingImages();
		uploadError = "";
	} else {
		pendingImages = [];
		pendingImageSources = new Map();
		pendingAttachmentsScopeTag = null;
		uploadNote = "";
		uploadError = "";
	}
	return undefined;
}

function loadScopeDraft(
	ownerKey: string,
	scopeRoomId: string,
	scopeThreadUid: string,
	options?: { ignoreEditingGuard?: boolean },
): void {
	const ignoreEditingGuard = options?.ignoreEditingGuard ?? false;
	const cachedThread = restoreScopeAttachmentsOnly(
		ownerKey,
		scopeRoomId,
		scopeThreadUid,
	);
	if (scopeThreadUid) {
		if (
			cachedThread &&
			(cachedThread.draft.content ||
				cachedThread.draft.mentionEntities.length > 0)
		) {
			applyLoadedDraft(cachedThread.draft);
		} else if (inputEl && (ignoreEditingGuard || !editingMessage)) {
			clearInput();
		}
		return;
	}
	loadRoomDraft(ownerKey, scopeRoomId, ignoreEditingGuard);
}

function saveThreadDraft(
	ownerKey: string,
	scopeRoomId: string,
	scopeThreadUid: string,
): void {
	const scopeKey = buildThreadScopeKey(ownerKey, scopeRoomId, scopeThreadUid);
	if (!scopeKey || editingMessage || !inputEl) return;
	const draft = readChatComposer(inputEl);
	if (hasComposerDraftContent(draft, pendingImages.length)) {
		threadComposerDrafts.set(scopeKey, {
			draft,
			pendingImages: [...pendingImages],
			pendingImageSources: new Map(pendingImageSources),
		});
	} else {
		threadComposerDrafts.delete(scopeKey);
	}
}

function saveThreadAttachmentsOnly(
	ownerKey: string,
	scopeRoomId: string,
	scopeThreadUid: string,
): void {
	const scopeKey = buildThreadScopeKey(ownerKey, scopeRoomId, scopeThreadUid);
	if (!scopeKey) return;
	const existing = threadComposerDrafts.get(scopeKey);
	const draft = existing?.draft ?? { content: "", mentionEntities: [] };
	if (hasComposerDraftContent(draft, pendingImages.length)) {
		threadComposerDrafts.set(scopeKey, {
			draft,
			pendingImages: [...pendingImages],
			pendingImageSources: new Map(pendingImageSources),
		});
	} else {
		threadComposerDrafts.delete(scopeKey);
	}
}

function resetComposerForAccountTransition(prevOwnerKey: string): void {
	composerEpoch += 1;
	sendUploadSeq += 1;
	inflightSendBatch = null;
	if (typingTimer) {
		clearTimeout(typingTimer);
		typingTimer = null;
	}
	lastTypingSentAt = 0;
	activeImageUploadCount = 0;
	activeMediaUploadCount = 0;
	isSendingAttachments = false;
	isPreviewingMarkdown = false;
	clearInput();
	pendingImages = [];
	pendingImageSources = new Map();
	pendingAttachmentsScopeTag = null;
	uploadError = "";
	uploadNote = "";
	activePopover = "none";
	mentionMenuOpen = false;
	mentionQuery = "";
	mentionActiveIndex = -1;
	mentionSavedRange = null;
	emojiRange = null;
	// 回复/编辑态生命周期由父组件（ChatWindow / ChatThreadView）单一负责，
	// 避免跨账号切换时误抹除父组件刚为新账号恢复的线程回复目标。
	purgeOwnedEntriesFromMap(threadComposerDrafts, prevOwnerKey);
	roomAttachmentDrafts.purgeOwner(prevOwnerKey);
	purgeAllOwnerScopedCaches(prevOwnerKey);
}

function triggerTyping(): void {
	if (isThreadMode) return;
	const now = Date.now();
	if (now - lastTypingSentAt > 2500) {
		lastTypingSentAt = now;
		engine.sendTyping(true);
	}
	if (typingTimer) clearTimeout(typingTimer);
	typingTimer = setTimeout(() => {
		engine.sendTyping(false);
		lastTypingSentAt = 0;
	}, 4500);
}

function syncMentionTrigger(): void {
	const match = getChatMentionQuery(inputEl);
	mentionSavedRange = match?.range ?? null;
	mentionMenuOpen = Boolean(match && mergedMentionCandidates.length);
	mentionQuery = match?.query ?? "";
	mentionActiveIndex = -1;
	if (mentionMenuOpen) activePopover = "none";
}

function handleCompositionStart(): void {
	isComposing = true;
	isInputEmpty = false;
	if (inputEl) {
		delete inputEl.dataset.empty;
	}
}

function handleCompositionEnd(): void {
	isComposing = false;
	lastCompositionEndAt = performance.now();
	syncInputState();
}

function syncInputStateInternal(isEditingSeed = false): void {
	if (!inputEl) return;
	if (document.activeElement === inputEl) {
		emojiRange = null;
	}
	const draft = readChatComposer(inputEl);
	inputText = draft.content;
	inputMentionEntities = draft.mentionEntities;
	const revisionStep = advanceTextDraftRevision(textDraftRevisionState, draft, {
		isEditing: Boolean(editingMessage),
		isEditingSeed,
	});
	textDraftRevisionState = revisionStep.state;
	const hasPills = inputEl.querySelector(".chat-mention-pill") !== null;
	const isBrowserBlankPlaceholder =
		!hasPills &&
		(inputEl.innerHTML === "" ||
			inputEl.innerHTML === "<br>" ||
			inputEl.innerHTML === "<div><br></div>" ||
			inputEl.innerHTML === "<p><br></p>");
	const isVisuallyEmpty =
		!isComposing &&
		!hasPills &&
		(inputText.length === 0 || isBrowserBlankPlaceholder);
	isInputEmpty = isVisuallyEmpty;
	if (isVisuallyEmpty) {
		inputEl.dataset.empty = "true";
		if (
			!isComposing &&
			document.activeElement !== inputEl &&
			isBrowserBlankPlaceholder &&
			inputEl.innerHTML !== ""
		) {
			inputEl.innerHTML = "";
		}
	} else {
		delete inputEl.dataset.empty;
	}
	const isEffectivelyEmpty = !inputText.trim() && !hasPills;
	if (isEffectivelyEmpty) {
		if (!isThreadMode) {
			if (typingTimer) clearTimeout(typingTimer);
			engine.sendTyping(false);
			lastTypingSentAt = 0;
		}
	} else if (!isEditingSeed) {
		triggerTyping();
	}
	if (revisionStep.shouldPersistDraft) {
		if (isThreadMode) {
			saveThreadDraft(activeUserKey, effectiveRoomId, threadRootUid);
		} else {
			saveRoomDraft(activeUserKey, effectiveRoomId, draft);
		}
	}
	if (!isComposing) {
		syncMentionTrigger();
	}
}

function syncInputState(): void {
	syncInputStateInternal(false);
}

function insertAtCursor(snippet: string, keepKeyboardHidden = false): void {
	if (!inputEl) {
		inputText += snippet;
		return;
	}
	if (!keepKeyboardHidden) focusInput(false);
	const selection = window.getSelection();
	const range = keepKeyboardHidden
		? emojiRange
		: selection?.rangeCount
			? selection.getRangeAt(0)
			: null;
	const node = document.createTextNode(snippet);
	if (range && inputEl.contains(range.commonAncestorContainer)) {
		range.deleteContents();
		range.insertNode(node);
	} else {
		inputEl.appendChild(node);
	}
	if (keepKeyboardHidden) {
		// 只更新保存的插入位置，修改浏览器选区会让输入法重新弹出。
		emojiRange = document.createRange();
		emojiRange.setStartAfter(node);
		emojiRange.collapse(true);
	} else {
		placeCaretAfter(node);
	}
	syncInputState();
}

function insertNewlineAtCursor(): void {
	if (!inputEl) return;
	focusInput(false);
	if (document.execCommand("insertLineBreak")) {
		syncInputState();
		return;
	}
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0 || !inputEl.contains(sel.anchorNode)) return;
	const range = sel.getRangeAt(0);
	range.deleteContents();
	const br = document.createElement("br");
	range.insertNode(br);
	let next = br.nextSibling;
	while (next && next.nodeType === Node.TEXT_NODE && next.nodeValue === "") {
		next = next.nextSibling;
	}
	if (!next) {
		const dummy = document.createElement("br");
		br.after(dummy);
	}
	const rangeAfter = document.createRange();
	rangeAfter.setStartAfter(br);
	rangeAfter.collapse(true);
	sel.removeAllRanges();
	sel.addRange(rangeAfter);
	syncInputState();
}

function selectMentionCandidate(candidate: ChatMentionCandidate): void {
	if (!inputEl || !mentionSavedRange) return;
	insertChatMention(
		inputEl,
		formatCandidateMentionName(candidate),
		candidate.userKey,
		mentionSavedRange,
	);
	syncInputState();
}

export function setInputDraft(
	draft: ChatDraft,
	options: boolean | { shouldFocus?: boolean; isEditingSeed?: boolean } = true,
): void {
	if (!inputEl) return;
	const shouldFocus =
		typeof options === "boolean" ? options : (options.shouldFocus ?? true);
	const isEditingSeed =
		typeof options === "boolean" ? false : Boolean(options.isEditingSeed);
	emojiRange = null;
	writeChatComposer(inputEl, draft);
	syncInputStateInternal(isEditingSeed);
	if (shouldFocus) focusInput(true);
}

export function clearInput(): void {
	isComposing = false;
	isInputEmpty = true;
	inputText = "";
	inputMentionEntities = [];
	textDraftRevisionState = syncTextDraftSignatureWithoutBump(
		textDraftRevisionState,
		{ content: "", mentionEntities: [] },
	);
	if (inputEl) {
		const wasFocused = document.activeElement === inputEl;
		inputEl.replaceChildren();
		inputEl.dataset.empty = "true";
		if (wasFocused) {
			const sel = window.getSelection();
			if (sel) {
				const range = document.createRange();
				range.setStart(inputEl, 0);
				range.collapse(true);
				sel.removeAllRanges();
				sel.addRange(range);
			}
		}
	}
	emojiRange = null;
	mentionSavedRange = null;
	mentionMenuOpen = false;
	mentionQuery = "";
}

export function closePopovers(): void {
	activePopover = "none";
	mentionMenuOpen = false;
}

export function containsTarget(target: Node | null): boolean {
	return Boolean(target && dockEl?.contains(target));
}

function ensureShareModalLoaded(preloadData = true): void {
	if (ChatShareModalComp) {
		if (preloadData) cachedPreloadShareData?.();
		return;
	}
	if (cachedShareModalComp) {
		ChatShareModalComp = cachedShareModalComp;
		if (preloadData) cachedPreloadShareData?.();
		return;
	}
	shareModalLoadError = false;
	if (!inflightShareModalImport) {
		inflightShareModalImport = import("../ChatShareModal.svelte")
			.then((mod) => {
				cachedShareModalComp = mod.default;
				cachedPreloadShareData = mod.preloadChatShareData;
				return mod.default;
			})
			.finally(() => {
				inflightShareModalImport = null;
			});
	}
	void inflightShareModalImport
		.then((comp) => {
			ChatShareModalComp = comp;
			if (preloadData) cachedPreloadShareData?.();
		})
		.catch((err) => {
			console.error("[chat] Failed to load ChatShareModal:", err);
			shareModalLoadError = true;
		});
}

function onSelectEmojiOrSticker(
	code: string,
	url?: string,
	lottieName?: string,
) {
	insertAtCursor(code, usesSoftKeyboard());
	activePopover = "none";
	if (url && typeof window !== "undefined") {
		const preloadImg = new Image();
		preloadImg.src = url;
	}
	if (lottieName) {
		void preloadLottieData(lottieName, config.normalizedChatServer).catch(
			() => {},
		);
	}
}

function toggleImageQuality() {
	if (isSendingAttachments) return;
	imageQuality = imageQuality === "compressed" ? "original" : "compressed";
	saveChatImageQuality(imageQuality);
	uploadError = "";
	uploadNote = describePendingImages();
}

function describePendingImages(): string {
	const images = pendingImages.filter(
		(entry) => entry.attachment.type === "image",
	);
	if (images.length === 0) return "";
	let original = 0;
	let output = 0;
	for (const entry of images) {
		const att = entry.attachment;
		original +=
			pendingImageSources.get(entry.localId)?.file.size ?? att.size ?? 0;
		output += att.size ?? 0;
	}
	if (imageQuality === "original") {
		return `原图 ${images.length} 张 · ${formatChatFileSize(original)}`;
	}
	if (original <= output) {
		return `图片 ${images.length} 张 · ${formatChatFileSize(output)}`;
	}
	return `图片 ${images.length} 张 · ${formatChatFileSize(original)} → ${formatChatFileSize(output)}`;
}

async function uploadImageAttachment(
	file: File,
	prefer: "waline" | "chat",
	quality: ChatImageQuality = imageQuality,
	guardSnapshot?: ChatComposerMutationSnapshot,
	isStillValid?: () => boolean,
): Promise<{
	attachment: ImageAttachment;
	originalSize: number;
	outputSize: number;
} | null> {
	const prepared = await prepareChatImageForSend(file, quality);
	if (
		(guardSnapshot && !isMutationSnapshotCurrent(guardSnapshot)) ||
		(isStillValid && !isStillValid())
	) {
		return null;
	}
	const chatBase = (
		config.normalizedChatServer || "https://chat-server.lengxiqwq.com"
	).trim();
	const useWaline =
		prefer === "waline" &&
		Boolean(config.walineServerUrl) &&
		prepared.file.size <= 5 * 1024 * 1024;

	if (useWaline) {
		const { url } = await uploadChatImage(
			prepared.file,
			config.walineServerUrl,
		);
		if (
			(guardSnapshot && !isMutationSnapshotCurrent(guardSnapshot)) ||
			(isStillValid && !isStillValid())
		) {
			return null;
		}
		return {
			attachment: {
				type: "image",
				url,
				name: prepared.file.name,
				size: prepared.size,
				width: prepared.width,
				height: prepared.height,
			},
			originalSize: prepared.originalSize,
			outputSize: prepared.size,
		};
	}

	if (!chatBase) {
		throw new Error("未配置图片上传服务");
	}
	const res = await uploadChatMedia(
		prepared.file,
		chatBase,
		session.walineToken,
	);
	if (
		(guardSnapshot && !isMutationSnapshotCurrent(guardSnapshot)) ||
		(isStillValid && !isStillValid())
	) {
		return null;
	}
	return {
		attachment: {
			type: "image",
			url: res.url,
			name: res.name || prepared.file.name,
			size: res.size || prepared.size,
			width: prepared.width,
			height: prepared.height,
		},
		originalSize: prepared.originalSize,
		outputSize: res.size || prepared.size,
	};
}

function isSendBatchValid(
	guardSnapshot: ChatComposerMutationSnapshot,
	batchLocalIds: ReadonlySet<string>,
	uploadSeq: number,
): boolean {
	return validateInflightSendBatch({
		snapshot: guardSnapshot,
		currentSnapshot: captureComposerMutationSnapshot(),
		expectedUploadSeq: uploadSeq,
		currentUploadSeq: sendUploadSeq,
		batchLocalIds,
		currentPendingAttachments: pendingImages,
		attachmentsScopeTag: pendingAttachmentsScopeTag,
		currentScopeTag: buildActiveAttachmentScopeTag(
			activeUserKey,
			effectiveRoomId,
			threadRootUid,
		),
	});
}

async function uploadPendingOriginals(
	guardSnapshot: ChatComposerMutationSnapshot,
	batchEntries: readonly PendingAttachmentEntry<ImageAttachment>[],
	batchLocalIds: ReadonlySet<string>,
	uploadSeq: number,
): Promise<ImageAttachment[] | null> {
	const sourceMap = new Map(pendingImageSources);
	const uploaded: ImageAttachment[] = [];
	const checkValid = () =>
		isSendBatchValid(guardSnapshot, batchLocalIds, uploadSeq);
	for (const entry of batchEntries) {
		const att = entry.attachment;
		const source =
			att.type === "image" ? sourceMap.get(entry.localId) : undefined;
		if (!source) {
			uploaded.push(att);
			continue;
		}
		const result = await uploadImageAttachment(
			source.file,
			source.prefer,
			"original",
			guardSnapshot,
			checkValid,
		);
		if (!result || !checkValid()) {
			return null;
		}
		uploaded.push({
			...result.attachment,
			width: result.attachment.width ?? att.width,
			height: result.attachment.height ?? att.height,
		});
	}
	return uploaded;
}

export async function processImageFiles(
	files: FileList | File[],
): Promise<void> {
	if (!session.currentUser) {
		session.openAuthModal();
		return;
	}
	if (!config.enableImageUpload || !config.walineServerUrl) {
		uploadError = "当前未启用图片上传服务";
		return;
	}
	const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
	if (list.length === 0) return;

	const MAX_FILE_SIZE = 100 * 1024 * 1024;
	const oversized = list.find((f) => f.size > MAX_FILE_SIZE);
	if (oversized) {
		uploadError = `图片“${oversized.name}”超过 100MB 上传限制`;
		return;
	}

	const remaining = Math.max(0, 3 - pendingImages.length);
	if (remaining === 0) {
		uploadError = "单条消息最多附带 3 张图片";
		return;
	}

	const snapshot = captureComposerMutationSnapshot();
	uploadError = "";
	uploadNote = "";
	activeImageUploadCount += 1;
	try {
		for (const file of list.slice(0, remaining)) {
			const result = await uploadImageAttachment(
				file,
				"waline",
				imageQuality,
				snapshot,
			);
			if (!result || !isMutationSnapshotCurrent(snapshot)) {
				return;
			}
			const entry: PendingAttachmentEntry<ImageAttachment> = {
				localId: createPendingAttachmentLocalId(),
				attachment: result.attachment,
			};
			pendingImages = [...pendingImages, entry];
			pendingImageSources.set(entry.localId, {
				file,
				prefer: "waline",
			});
			uploadNote = isSendingAttachments
				? "正在上传原图…"
				: describePendingImages();
			syncCurrentRoomAttachmentsCache(
				snapshot.ownerKey,
				snapshot.roomId,
				snapshot.threadUid,
			);
			if (snapshot.threadUid) {
				if (editingMessage) {
					saveThreadAttachmentsOnly(
						snapshot.ownerKey,
						snapshot.roomId,
						snapshot.threadUid,
					);
				} else {
					saveThreadDraft(
						snapshot.ownerKey,
						snapshot.roomId,
						snapshot.threadUid,
					);
				}
			}
		}
	} catch (err) {
		if (isMutationSnapshotCurrent(snapshot)) {
			uploadError = err instanceof Error ? err.message : "图片上传失败";
		}
	} finally {
		if (isMutationSnapshotCurrent(snapshot)) {
			activeImageUploadCount = Math.max(0, activeImageUploadCount - 1);
		}
	}
}

export async function processMediaFiles(
	files: FileList | File[],
): Promise<void> {
	if (!session.currentUser) {
		session.openAuthModal();
		return;
	}
	const list = Array.from(files);
	if (mediaFileInputEl) {
		mediaFileInputEl.value = "";
	}
	if (galleryFileInputEl) {
		galleryFileInputEl.value = "";
	}
	if (list.length === 0) return;

	const MAX_FILE_SIZE = 100 * 1024 * 1024;
	const oversized = list.find((f) => f.size > MAX_FILE_SIZE);
	if (oversized) {
		uploadError = `文件“${oversized.name}”超过 100MB 上传限制`;
		return;
	}

	const remaining = Math.max(0, 3 - pendingImages.length);
	if (remaining === 0) {
		uploadError = "单条消息最多附带 3 个附件";
		return;
	}

	const snapshot = captureComposerMutationSnapshot();
	uploadError = "";
	uploadNote = "";
	activeMediaUploadCount += 1;
	const chatBase =
		config.normalizedChatServer || "https://chat-server.lengxiqwq.com";
	try {
		for (const file of list.slice(0, remaining)) {
			const isImage = file.type.startsWith("image/");
			const prepared = isImage
				? await prepareChatImageForSend(file, imageQuality)
				: null;
			if (!isMutationSnapshotCurrent(snapshot)) {
				return;
			}
			const res = await uploadChatMedia(
				prepared?.file ?? file,
				chatBase,
				session.walineToken,
			);
			if (!isMutationSnapshotCurrent(snapshot)) {
				return;
			}
			const attachment: ImageAttachment = {
				type: res.type,
				url: res.url,
				name: prepared?.file.name || res.name,
				size: res.size || prepared?.size,
				width: prepared?.width,
				height: prepared?.height,
			};
			const entry: PendingAttachmentEntry<ImageAttachment> = {
				localId: createPendingAttachmentLocalId(),
				attachment,
			};
			pendingImages = [...pendingImages, entry];
			if (isImage) {
				pendingImageSources.set(entry.localId, { file, prefer: "chat" });
				uploadNote = isSendingAttachments
					? "正在上传原图…"
					: describePendingImages();
			}
			syncCurrentRoomAttachmentsCache(
				snapshot.ownerKey,
				snapshot.roomId,
				snapshot.threadUid,
			);
			if (snapshot.threadUid) {
				if (editingMessage) {
					saveThreadAttachmentsOnly(
						snapshot.ownerKey,
						snapshot.roomId,
						snapshot.threadUid,
					);
				} else {
					saveThreadDraft(
						snapshot.ownerKey,
						snapshot.roomId,
						snapshot.threadUid,
					);
				}
			}
		}
	} catch (err) {
		if (isMutationSnapshotCurrent(snapshot)) {
			uploadError = err instanceof Error ? err.message : "附件上传失败";
		}
	} finally {
		if (isMutationSnapshotCurrent(snapshot)) {
			activeMediaUploadCount = Math.max(0, activeMediaUploadCount - 1);
		}
	}
}

function removePendingImage(localId: string): void {
	const existed = pendingImages.some((entry) => entry.localId === localId);
	if (!existed) return;
	pendingImageSources.delete(localId);
	pendingImages = pendingImages.filter((entry) => entry.localId !== localId);
	if (shouldCancelInflightSendBatch(inflightSendBatch, localId)) {
		sendUploadSeq += 1;
		inflightSendBatch = null;
		isSendingAttachments = false;
	}
	uploadNote = isSendingAttachments
		? "正在上传原图…"
		: describePendingImages();
	syncCurrentRoomAttachmentsCache();
	if (isThreadMode) {
		if (editingMessage) {
			saveThreadAttachmentsOnly(activeUserKey, effectiveRoomId, threadRootUid);
		} else {
			saveThreadDraft(activeUserKey, effectiveRoomId, threadRootUid);
		}
	}
}

function usesSoftKeyboard(): boolean {
	return isSoftKeyboardDevice;
}

// 工具栏按下时先保住焦点，避免键盘提前收起导致按钮在 click 前移位。
function keepComposerFocus(event: MouseEvent) {
	if (
		event.button === 0 &&
		usesSoftKeyboard() &&
		document.activeElement === inputEl &&
		event.target instanceof Element &&
		event.target.closest("button, label.chat-tool-btn")
	) {
		const selection = window.getSelection();
		if (selection?.rangeCount && inputEl?.contains(selection.anchorNode)) {
			emojiRange = selection.getRangeAt(0).cloneRange();
		}
		event.preventDefault();
	}
}

function openAttachmentPicker(event: MouseEvent, input: HTMLInputElement | null) {
	if (isUploadingImage || isUploadingMedia || !session.currentUser) {
		event.preventDefault();
		if (!session.currentUser) session.openAuthModal();
		return;
	}
	if (activePopover !== "none") activePopover = "none";
	mentionMenuOpen = false;
	// 触屏端始终阻止 label 默认把焦点转给隐藏的 file input（避免关闭系统选图器后焦点滞留在隐藏控件上引发二次聚焦闪烁）。
	if (input && event.target !== input && usesSoftKeyboard()) {
		event.preventDefault();
		if (document.activeElement === inputEl) {
			inputEl.blur();
		}
		input.click();
	}
}

function dismissSoftKeyboard(preserveSelection = false) {
	if (!inputEl || !usesSoftKeyboard()) return;
	if (preserveSelection && document.activeElement === inputEl) {
		const selection = window.getSelection();
		emojiRange =
			selection?.rangeCount && inputEl.contains(selection.anchorNode)
				? selection.getRangeAt(0).cloneRange()
				: null;
	}
	if (document.activeElement === inputEl) {
		inputEl.blur();
	}
}

function handleInputActivate() {
	emojiRange = null;
	if (activePopover !== "none") {
		activePopover = "none";
	}
}

function handleWindowClickToDismissKeyboard(event: MouseEvent) {
	if (!inputEl || document.activeElement !== inputEl || !usesSoftKeyboard()) {
		return;
	}
	const target = event.target;
	if (!(target instanceof Element) || dockEl?.contains(target)) {
		return;
	}
	if (!target.closest("[data-chat-message-scroll]")) {
		return;
	}
	if (
		target.closest(
			'a[href], button, input, textarea, select, [contenteditable], summary, video, audio, label, [role="button"], [role="link"], [data-chat-image], .chat-msg-image, .chat-spoiler',
		)
	) {
		return;
	}
	const sel = window.getSelection();
	if (sel && !sel.isCollapsed && !inputEl.contains(sel.anchorNode)) {
		return;
	}
	inputEl.blur();
}

async function handleSend() {
	if (isSendingAttachments) return;
	if (inputEl && isComposing) {
		// 输入法仍在组词时直接点发送，先读出当前文本并失焦结束组词，避免清空 DOM 打坏输入法状态。
		const liveDraft = readChatComposer(inputEl);
		inputText = liveDraft.content;
		inputMentionEntities = liveDraft.mentionEntities;
		const revisionStep = advanceTextDraftRevision(
			textDraftRevisionState,
			liveDraft,
			{ isEditing: Boolean(editingMessage) },
		);
		textDraftRevisionState = revisionStep.state;
		isComposing = false;
		inputEl.blur();
	}
	const rawSentDraft: ChatDraft = {
		content: inputText,
		mentionEntities: [...inputMentionEntities],
	};
	const { content: trimmed, mentionEntities } = trimChatDraft(rawSentDraft);
	if (!trimmed && pendingImages.length === 0) return;
	if (!session.currentUser) {
		session.openAuthModal();
		return;
	}

	const sendSnapshot = captureComposerMutationSnapshot();
	const sentTextDraftRevision = textDraftRevisionState.revision;
	const currentScopeTag = buildActiveAttachmentScopeTag(
		sendSnapshot.ownerKey,
		sendSnapshot.roomId,
		sendSnapshot.threadUid,
	);
	const replyToUid = replyingTo?.msgUid || "";

	if (!isThreadMode) {
		if (typingTimer) {
			clearTimeout(typingTimer);
			typingTimer = null;
		}
		engine.sendTyping(false);
		lastTypingSentAt = 0;
	}

	if (editingMessage) {
		engine.editMessage(editingMessage.msgUid, trimmed, mentionEntities);
		onClearEdit();
		clearInput();
		pendingImages = [];
		pendingImageSources = new Map();
		pendingAttachmentsScopeTag = null;
		uploadNote = "";
		loadScopeDraft(
			sendSnapshot.ownerKey,
			sendSnapshot.roomId,
			sendSnapshot.threadUid,
			{ ignoreEditingGuard: true },
		);
		onClearReply();
		return;
	}

	const hasValidScopedAttachments = assertAttachmentsMatchScope(
		pendingAttachmentsScopeTag,
		currentScopeTag,
		pendingImages.length,
	);
	if (!hasValidScopedAttachments) {
		pendingImages = [];
		pendingImageSources = new Map();
		pendingAttachmentsScopeTag = null;
		uploadNote = "";
		if (!trimmed) {
			return;
		}
	}

	const batchEntries: PendingAttachmentEntry<ImageAttachment>[] =
		hasValidScopedAttachments ? [...pendingImages] : [];
	const batchLocalIds = new Set<string>(
		batchEntries.map((entry) => entry.localId),
	);
	let attachments: ImageAttachment[] = batchEntries.map(
		(entry) => entry.attachment,
	);
	let activeUploadSeq = sendUploadSeq;

	if (
		batchEntries.length > 0 &&
		imageQuality === "original" &&
		batchEntries.some(
			(entry) =>
				entry.attachment.type === "image" &&
				pendingImageSources.has(entry.localId),
		)
	) {
		const uploadSeq = ++sendUploadSeq;
		activeUploadSeq = uploadSeq;
		inflightSendBatch = {
			uploadSeq,
			localIds: batchLocalIds,
		};
		isSendingAttachments = true;
		uploadError = "";
		uploadNote = "正在上传原图…";
		try {
			const uploaded = await uploadPendingOriginals(
				sendSnapshot,
				batchEntries,
				batchLocalIds,
				uploadSeq,
			);
			if (
				!uploaded ||
				!isSendBatchValid(sendSnapshot, batchLocalIds, uploadSeq)
			) {
				return;
			}
			attachments = uploaded;
		} catch (err) {
			if (
				isMutationSnapshotCurrent(sendSnapshot) &&
				sendUploadSeq === uploadSeq
			) {
				uploadError = err instanceof Error ? err.message : "原图上传失败";
				uploadNote = describePendingImages();
			}
			return;
		} finally {
			if (sendUploadSeq === uploadSeq) {
				if (inflightSendBatch?.uploadSeq === uploadSeq) {
					inflightSendBatch = null;
				}
				if (isMutationSnapshotCurrent(sendSnapshot)) {
					isSendingAttachments = false;
				}
			}
		}
	}

	if (!isSendBatchValid(sendSnapshot, batchLocalIds, activeUploadSeq)) {
		return;
	}

	const sent = engine.sendMessage(
		trimmed,
		attachments,
		mentionEntities,
		replyToUid || undefined,
		sendSnapshot.threadUid || undefined,
	);
	const postSend = reconcilePostSendComposerState({
		sendAccepted: sent,
		snapshot: sendSnapshot,
		currentSnapshot: captureComposerMutationSnapshot(),
		sentLocalIds: batchLocalIds,
		currentPendingAttachments: pendingImages,
		currentPendingSources: pendingImageSources,
		sentTextDraftRevision,
		currentTextDraftRevision: textDraftRevisionState.revision,
		isEditingNow: Boolean(editingMessage),
		sentReplyToUid: replyToUid,
		currentReplyToUid: replyingTo?.msgUid || "",
	});
	if (!postSend.applied) {
		if (isMutationSnapshotCurrent(sendSnapshot)) {
			uploadNote = describePendingImages();
		}
		return;
	}
	if (postSend.shouldClearInput) {
		clearInput();
		isPreviewingMarkdown = false;
	}
	pendingImages = postSend.remainingAttachments;
	pendingImageSources = postSend.remainingSources;
	if (sendSnapshot.threadUid) {
		const threadKey = buildThreadScopeKey(
			sendSnapshot.ownerKey,
			sendSnapshot.roomId,
			sendSnapshot.threadUid,
		);
		if (postSend.shouldClearPersistedTextDraft) {
			if (threadKey) {
				if (pendingImages.length > 0) {
					threadComposerDrafts.set(threadKey, {
						draft: { content: "", mentionEntities: [] },
						pendingImages: [...pendingImages],
						pendingImageSources: new Map(pendingImageSources),
					});
				} else {
					threadComposerDrafts.delete(threadKey);
				}
			}
		} else if (editingMessage) {
			saveThreadAttachmentsOnly(
				sendSnapshot.ownerKey,
				sendSnapshot.roomId,
				sendSnapshot.threadUid,
			);
		} else {
			saveThreadDraft(
				sendSnapshot.ownerKey,
				sendSnapshot.roomId,
				sendSnapshot.threadUid,
			);
		}
		pendingAttachmentsScopeTag =
			pendingImages.length > 0
				? buildActiveAttachmentScopeTag(
						sendSnapshot.ownerKey,
						sendSnapshot.roomId,
						sendSnapshot.threadUid,
					)
				: null;
	} else {
		if (postSend.shouldClearPersistedTextDraft) {
			const storedPreserved = readScopedRoomDraftRecord(
				sendSnapshot.ownerKey,
				sendSnapshot.roomId,
			).preservedDraft;
			const pendingSaved = session.findMatchingAnonymousRecovery(
				sendSnapshot.ownerKey,
				sendSnapshot.roomId,
				"",
				"saved-draft",
			);
			const targetSaved =
				storedPreserved ??
				(pendingSaved
					? {
							content: pendingSaved.content,
							mentionEntities: pendingSaved.mentionEntities,
						}
					: null);
			const clearPreserved = shouldClearPreservedDraftAfterSend(
				rawSentDraft,
				{ content: trimmed, mentionEntities },
				targetSaved,
			);
			if (clearPreserved) {
				session.clearAnonymousRecoveryContext(
					sendSnapshot.ownerKey,
					sendSnapshot.roomId,
					"",
					pendingSaved?.entryId
						? { entryId: pendingSaved.entryId, source: "saved-draft" }
						: { source: "saved-draft" },
				);
				clearRoomDraft(sendSnapshot.ownerKey, sendSnapshot.roomId, {
					includePreserved: true,
				});
			} else {
				clearRoomDraft(sendSnapshot.ownerKey, sendSnapshot.roomId);
			}
		}
		const roomAttachKey = buildComposerScopeKey(
			sendSnapshot.ownerKey,
			sendSnapshot.roomId,
			"",
		);
		if (pendingImages.length > 0) {
			pendingAttachmentsScopeTag = buildActiveAttachmentScopeTag(
				sendSnapshot.ownerKey,
				sendSnapshot.roomId,
				"",
			);
			if (roomAttachKey) {
				roomAttachmentDrafts.save(
					roomAttachKey,
					pendingImages,
					pendingImageSources,
				);
			}
		} else {
			pendingAttachmentsScopeTag = null;
			roomAttachmentDrafts.clear(roomAttachKey);
		}
	}
	if (postSend.shouldClearReply) {
		onClearReply();
	}
	onDidSend?.();
	uploadError = "";
	if (postSend.shouldResetImageQuality) {
		imageQuality = "compressed";
		saveChatImageQuality(imageQuality);
	}
	uploadNote = describePendingImages();
	if (postSend.shouldClearInput) {
		activePopover = "none";
	}
}

function handleDismissAnonymousRecovery(): void {
	const entry = activeAnonymousRecovery;
	if (
		!entry ||
		normalizeChatDraftOwnerKey(entry.sessionOwnerKey) !== activeUserKey
	) {
		return;
	}
	const isSavedDraft = entry.source === "saved-draft";
	session.clearAnonymousRecoveryContext(
		activeUserKey,
		entry.originRoomId,
		entry.originThreadUid,
		entry.entryId
			? { entryId: entry.entryId, source: entry.source }
			: { source: entry.source },
	);
	if (isSavedDraft && !entry.originThreadUid && activeUserKey) {
		clearScopedPreservedRoomDraft(activeUserKey, entry.originRoomId);
		if (
			!isThreadMode &&
			!editingMessage &&
			entry.originRoomId === effectiveRoomId &&
			inputEl
		) {
			saveRoomDraft(activeUserKey, effectiveRoomId, readChatComposer(inputEl));
		}
	}
}

function handleRestoreAnonymousRecovery(): void {
	const entry = matchingAnonymousRecovery;
	if (
		!entry ||
		normalizeChatDraftOwnerKey(entry.sessionOwnerKey) !== activeUserKey ||
		editingMessage ||
		!inputEl
	) {
		return;
	}
	const existingDraft = readChatComposer(inputEl);
	const merged = mergeRecoveryDraftWithExisting(existingDraft, {
		content: entry.content,
		mentionEntities: entry.mentionEntities,
	});
	// 先按精确 entryId 清除该条恢复项并清理同房 preservedDraft，再将合并结果写回输入框并落盘，
	// 确保同上下文中更早的匿名待恢复项不被误清。
	session.clearAnonymousRecoveryContext(
		activeUserKey,
		entry.originRoomId,
		entry.originThreadUid,
		entry.entryId
			? { entryId: entry.entryId, source: entry.source }
			: { source: entry.source },
	);
	if (
		entry.source === "saved-draft" &&
		!entry.originThreadUid &&
		activeUserKey
	) {
		clearScopedPreservedRoomDraft(activeUserKey, entry.originRoomId);
	}
	const wasPreviewingMarkdown = isPreviewingMarkdown;
	const shouldFocus = !usesSoftKeyboard();
	if (wasPreviewingMarkdown) {
		isPreviewingMarkdown = false;
	}
	setInputDraft(merged.draft, {
		shouldFocus: shouldFocus && !wasPreviewingMarkdown,
	});
	if (wasPreviewingMarkdown && shouldFocus) {
		void tick().then(() => {
			focusInput(true);
		});
	}
	const anonymousSourceLabel = activeUserKey ? "登录前" : "切换频道前";
	const draftSourceLabel =
		entry.source === "saved-draft" ? "当前账号已保存" : anonymousSourceLabel;
	session.showNotice(
		merged.mode === "append"
			? `已将${draftSourceLabel}草稿追加到输入框末尾`
			: entry.source === "saved-draft"
				? `已恢复${draftSourceLabel}草稿`
				: `已恢复${draftSourceLabel}未发送草稿`,
		"success",
	);
}

async function handleCopyAnonymousRecovery(): Promise<void> {
	const entry = activeAnonymousRecovery;
	if (
		!entry ||
		normalizeChatDraftOwnerKey(entry.sessionOwnerKey) !== activeUserKey
	) {
		return;
	}
	const anonymousSourceLabel = activeUserKey ? "登录前" : "切换频道前";
	const draftSourceLabel =
		entry.source === "saved-draft" ? "当前账号已保存" : anonymousSourceLabel;
	const text = entry.content;
	try {
		if (
			typeof navigator !== "undefined" &&
			navigator.clipboard &&
			typeof navigator.clipboard.writeText === "function"
		) {
			await navigator.clipboard.writeText(text);
			session.showNotice(`已复制${draftSourceLabel}草稿文字`, "success");
			return;
		}
	} catch {
		// 降级尝试 execCommand 或展示可读提示
	}
	let copied = false;
	if (typeof document !== "undefined") {
		const textarea = document.createElement("textarea");
		textarea.value = text;
		textarea.setAttribute("readonly", "true");
		textarea.style.position = "fixed";
		textarea.style.opacity = "0";
		textarea.style.pointerEvents = "none";
		document.body.appendChild(textarea);
		try {
			textarea.select();
			copied = document.execCommand("copy");
		} catch {
			copied = false;
		} finally {
			textarea.remove();
		}
	}
	if (copied) {
		session.showNotice(`已复制${draftSourceLabel}草稿文字`, "success");
	} else {
		session.showNotice(
			"剪贴板不可用，请切回原频道恢复草稿或手动复制",
			"warning",
		);
	}
}

function handleShareBlogContent(payload: string) {
	if (!session.currentUser) {
		session.openAuthModal();
		return;
	}
	const replyToUid = replyingTo?.msgUid || "";
	const sent = engine.sendMessage(
		payload,
		[],
		[],
		replyToUid || undefined,
		threadRootUid || undefined,
	);
	if (!sent) return;
	onDidSend?.();
	onClearReply();
}

function toggleMarkdownPreview() {
	activePopover = "none";
	mentionMenuOpen = false;
	isPreviewingMarkdown = !isPreviewingMarkdown;
	if (isPreviewingMarkdown) {
		dismissSoftKeyboard(false);
	} else if (!usesSoftKeyboard()) {
		void tick().then(() => {
			focusInput(false);
		});
	}
}

function handleKeydown(e: KeyboardEvent) {
	if (
		isComposing ||
		e.isComposing ||
		e.key === "Process" ||
		e.keyCode === 229
	) {
		return;
	}

	if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
		e.preventDefault();
		toggleMarkdownPreview();
		return;
	}

	if (mentionMenuOpen && filteredMentionCandidates.length > 0) {
		const count = filteredMentionCandidates.length;
		if (e.key === "ArrowUp") {
			e.preventDefault();
			mentionActiveIndex = (mentionActiveIndex + 1) % count;
			return;
		}
		if (e.key === "ArrowDown") {
			e.preventDefault();
			mentionActiveIndex =
				mentionActiveIndex < 0 ? 0 : (mentionActiveIndex - 1 + count) % count;
			return;
		}
		const picked = filteredMentionCandidates[mentionActiveIndex];
		if (picked && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
			e.preventDefault();
			selectMentionCandidate(picked);
			return;
		}
		if (e.key === "Escape") {
			e.preventDefault();
			mentionMenuOpen = false;
			return;
		}
	}

	if (e.key === "Backspace" && deleteChatMentionBeforeCaret(inputEl)) {
		e.preventDefault();
		syncInputState();
		return;
	}

	if (e.key === "Escape") {
		if (activePopover !== "none") {
			e.preventDefault();
			e.stopPropagation();
			activePopover = "none";
			return;
		}
		if (isPreviewingMarkdown) {
			e.preventDefault();
			e.stopPropagation();
			isPreviewingMarkdown = false;
			return;
		}
		if (editingMessage) {
			e.preventDefault();
			e.stopPropagation();
			onClearEdit();
			clearInput();
			loadScopeDraft(activeUserKey, effectiveRoomId, threadRootUid, {
				ignoreEditingGuard: true,
			});
			return;
		}
		if (replyingTo) {
			e.preventDefault();
			e.stopPropagation();
			onClearReply();
			return;
		}
	}

	if (e.key === "Enter") {
		// Safari 在输入法按回车确认时会先触发 compositionend 再派发 keydown Enter。
		if (performance.now() - lastCompositionEndAt < 40) return;

		if (usesSoftKeyboard()) {
			if (e.ctrlKey || e.metaKey) {
				e.preventDefault();
				void handleSend();
			}
			// 手机/触屏软键盘默认回车换行，交由浏览器原生处理以保持输入法与光标稳定。
			return;
		}

		const isCtrlEnterSend = session.sendKeyMode === "ctrl-enter";
		if (isCtrlEnterSend) {
			if (e.ctrlKey || e.metaKey) {
				e.preventDefault();
				void handleSend();
				return;
			}
			e.preventDefault();
			insertNewlineAtCursor();
			return;
		}
		if (!e.shiftKey) {
			e.preventDefault();
			void handleSend();
			return;
		}
		e.preventDefault();
		insertNewlineAtCursor();
	}
}

function handleBeforeInput() {
	if (isPreviewingMarkdown) isPreviewingMarkdown = false;
}

function handlePaste(e: ClipboardEvent) {
	const items = e.clipboardData?.files;
	if (items && items.length > 0) {
		const files = Array.from(items);
		const imageFiles = files.filter((f) => f.type.startsWith("image/"));
		const otherFiles = files.filter((f) => !f.type.startsWith("image/"));
		if (imageFiles.length > 0) {
			e.preventDefault();
			void processImageFiles(imageFiles);
			return;
		}
		if (otherFiles.length > 0) {
			e.preventDefault();
			void processMediaFiles(otherFiles);
			return;
		}
	}
	if (e.clipboardData) {
		e.preventDefault();
		const text = e.clipboardData.getData("text/plain");
		if (text) {
			insertAtCursor(text);
		}
	}
}

function handleInputBgDragEnter(e: DragEvent) {
	if (isThreadMode || !import.meta.env.DEV) return;
	if (!e.dataTransfer?.types?.includes("Files")) return;
	e.preventDefault();
	e.stopPropagation();
	inputDragCounter += 1;
	inputDragActive = true;
	onResetOuterDrag?.();
}

function handleInputBgDragOver(e: DragEvent) {
	if (isThreadMode || !import.meta.env.DEV) return;
	if (!e.dataTransfer?.types?.includes("Files")) return;
	e.preventDefault();
	e.stopPropagation();
	if (e.dataTransfer) {
		e.dataTransfer.dropEffect = "copy";
	}
	inputDragActive = true;
	onResetOuterDrag?.();
}

function handleInputBgDragLeave(e: DragEvent) {
	if (isThreadMode || !import.meta.env.DEV) return;
	e.preventDefault();
	e.stopPropagation();
	inputDragCounter = Math.max(0, inputDragCounter - 1);
	if (inputDragCounter === 0) {
		inputDragActive = false;
	}
}

async function handleInputBgDrop(e: DragEvent) {
	if (isThreadMode || !import.meta.env.DEV) return;
	e.preventDefault();
	e.stopPropagation();
	inputDragCounter = 0;
	inputDragActive = false;
	onResetOuterDrag?.();
	const files = Array.from(e.dataTransfer?.files || []);
	const imageFile = files.find((f) => f.type.startsWith("image/"));
	if (!imageFile) {
		session.showNotice("请拖入图片文件以预览输入框壁纸");
		return;
	}
	try {
		await saveDevPanelWallpaperPreview("input", imageFile);
		session.showNotice(`已更新输入框壁纸预览：${imageFile.name}`);
	} catch (err) {
		session.showNotice(
			`保存输入框壁纸预览失败：${err instanceof Error ? err.message : "本地存储不可用"}`,
			"error",
		);
	}
}

$effect(() => {
	const ev = session.mentionEvent;
	if (isThreadMode) return;
	if (ev && ev.seq !== lastMentionSeq) {
		lastMentionSeq = ev.seq;
		const userKey = ev.userKey;
		if (!inputEl || !userKey) return;
		const candidate = mergedMentionCandidates.find(
			(member) => member.userKey === userKey,
		);
		const label = formatCandidateMentionName(
			candidate ?? { name: ev.name, userKey },
		);
		insertChatMention(inputEl, label, userKey);
		syncInputState();
	}
});

let lastComposerScope: ChatComposerScope | null = null;
let hadEditingInScope = false;

$effect(() => {
	const nextScope: ChatComposerScope = {
		ownerKey: activeUserKey,
		roomId: effectiveRoomId,
		threadUid: threadRootUid,
	};
	const el = inputEl;
	if (!el) return;

	const prevScope = lastComposerScope;
	const isEditingNow = untrack(() => Boolean(editingMessage));
	const pendingCount = untrack(() => pendingImages.length);
	const liveDraft = readChatComposer(el);
	const hasUnsavedContent = hasComposerDraftContent(liveDraft, pendingCount);

	const action = resolveComposerScopeTransition(prevScope, nextScope, {
		hasUnsavedComposerContent: hasUnsavedContent,
		isEditing: isEditingNow,
	});
	lastComposerScope = nextScope;

	if (action.kind === "noop") {
		return;
	}

	if (action.kind === "initial-load") {
		untrack(() => {
			if (action.scope.ownerKey) {
				session.claimAnonymousRecoveryForOwner(action.scope.ownerKey);
			}
			loadScopeDraft(
				action.scope.ownerKey,
				action.scope.roomId,
				action.scope.threadUid,
			);
		});
		return;
	}

	if (action.kind === "login-preserve-and-claim") {
		untrack(() => {
			session.claimAnonymousRecoveryForOwner(action.scope.ownerKey);
			if (isEditingNow) return;
			if (action.scope.threadUid) {
				syncCurrentRoomAttachmentsCache(
					action.scope.ownerKey,
					action.scope.roomId,
					action.scope.threadUid,
				);
				saveThreadDraft(
					action.scope.ownerKey,
					action.scope.roomId,
					action.scope.threadUid,
				);
			} else {
				syncCurrentRoomAttachmentsCache(
					action.scope.ownerKey,
					action.scope.roomId,
					"",
				);
				const savedRecord = readScopedRoomDraftRecord(
					action.scope.ownerKey,
					action.scope.roomId,
				);
				const claimPlan = resolveSameRoomLoginDraftRecordClaim(
					liveDraft,
					savedRecord,
				);
				if (claimPlan.kind === "claim-live") {
					writeScopedRoomDraftWithPreserved(
						action.scope.ownerKey,
						action.scope.roomId,
						claimPlan.nextMainDraft,
						claimPlan.nextPreservedDraft,
					);
					syncSavedDraftRecoveryFromStorage(
						action.scope.ownerKey,
						action.scope.roomId,
						claimPlan.nextPreservedDraft,
					);
				} else if (claimPlan.kind === "load-saved-keep-attachments") {
					if (claimPlan.shouldRewriteStorage) {
						writeScopedRoomDraftWithPreserved(
							action.scope.ownerKey,
							action.scope.roomId,
							claimPlan.loadedDraft,
							claimPlan.nextPreservedDraft,
						);
					}
					applyLoadedDraft(claimPlan.loadedDraft);
					syncSavedDraftRecoveryFromStorage(
						action.scope.ownerKey,
						action.scope.roomId,
						claimPlan.nextPreservedDraft,
					);
				} else {
					for (const extraDraft of claimPlan.extraRecoveryDrafts) {
						session.stashAnonymousRecovery({
							content: extraDraft.content,
							mentionEntities: extraDraft.mentionEntities,
							originRoomId: action.scope.roomId,
							originThreadUid: "",
							sessionOwnerKey: action.scope.ownerKey,
							source: "anonymous",
							preserveExisting: true,
						});
					}
					writeScopedRoomDraftWithPreserved(
						action.scope.ownerKey,
						action.scope.roomId,
						claimPlan.nextMainDraft,
						claimPlan.nextPreservedDraft,
					);
					syncSavedDraftRecoveryFromStorage(
						action.scope.ownerKey,
						action.scope.roomId,
						claimPlan.nextPreservedDraft,
					);
				}
			}
		});
		return;
	}

	if (action.kind === "login-load-saved") {
		untrack(() => {
			session.claimAnonymousRecoveryForOwner(action.scope.ownerKey);
			loadScopeDraft(
				action.scope.ownerKey,
				action.scope.roomId,
				action.scope.threadUid,
			);
		});
		return;
	}

	if (action.kind === "login-switch-scope") {
		untrack(() => {
			session.claimAnonymousRecoveryForOwner(action.nextScope.ownerKey);
			if (
				!isEditingNow &&
				!hadEditingInScope &&
				liveDraft.content.trim().length > 0
			) {
				session.stashAnonymousRecovery({
					content: liveDraft.content,
					mentionEntities: liveDraft.mentionEntities,
					originRoomId: action.prevScope.roomId,
					originThreadUid: action.prevScope.threadUid,
					sessionOwnerKey: action.nextScope.ownerKey,
					preserveExisting: true,
				});
			}
			composerEpoch += 1;
			sendUploadSeq += 1;
			inflightSendBatch = null;
			if (typingTimer) {
				clearTimeout(typingTimer);
				typingTimer = null;
			}
			lastTypingSentAt = 0;
			activeImageUploadCount = 0;
			activeMediaUploadCount = 0;
			isSendingAttachments = false;
			isPreviewingMarkdown = false;
			activePopover = "none";
			mentionMenuOpen = false;
			mentionQuery = "";
			mentionActiveIndex = -1;
			mentionSavedRange = null;
			emojiRange = null;
			uploadError = "";
			uploadNote = "";
			clearInput();
			pendingImages = [];
			pendingImageSources = new Map();
			pendingAttachmentsScopeTag = null;
			loadScopeDraft(
				action.nextScope.ownerKey,
				action.nextScope.roomId,
				action.nextScope.threadUid,
				{ ignoreEditingGuard: true },
			);
		});
		return;
	}

	if (action.kind === "account-clear") {
		untrack(() => {
			resetComposerForAccountTransition(action.prevOwnerKey);
			if (action.shouldLoadNext) {
				loadScopeDraft(
					action.nextScope.ownerKey,
					action.nextScope.roomId,
					action.nextScope.threadUid,
					{ ignoreEditingGuard: true },
				);
			}
		});
		return;
	}

	if (action.kind === "scope-switch") {
		untrack(() => {
			composerEpoch += 1;
			sendUploadSeq += 1;
			inflightSendBatch = null;
			activeImageUploadCount = 0;
			activeMediaUploadCount = 0;
			isSendingAttachments = false;

			const prevScopeTag = buildActiveAttachmentScopeTag(
				action.prevScope.ownerKey,
				action.prevScope.roomId,
				action.prevScope.threadUid,
			);
			const attachmentsBelongToPrev = assertAttachmentsMatchScope(
				pendingAttachmentsScopeTag,
				prevScopeTag,
				pendingImages.length,
			);

			if (action.prevScope.ownerKey) {
				if (action.prevScope.threadUid) {
					if (!isEditingNow && !hadEditingInScope) {
						saveThreadDraft(
							action.prevScope.ownerKey,
							action.prevScope.roomId,
							action.prevScope.threadUid,
						);
					} else if (attachmentsBelongToPrev) {
						saveThreadAttachmentsOnly(
							action.prevScope.ownerKey,
							action.prevScope.roomId,
							action.prevScope.threadUid,
						);
					}
				} else {
					if (attachmentsBelongToPrev) {
						const prevRoomAttachKey = buildComposerScopeKey(
							action.prevScope.ownerKey,
							action.prevScope.roomId,
							"",
						);
						if (prevRoomAttachKey) {
							if (pendingImages.length > 0) {
								roomAttachmentDrafts.save(
									prevRoomAttachKey,
									pendingImages,
									pendingImageSources,
								);
							} else {
								roomAttachmentDrafts.clear(prevRoomAttachKey);
							}
						}
					}
					if (!isEditingNow && !hadEditingInScope) {
						saveRoomDraft(
							action.prevScope.ownerKey,
							action.prevScope.roomId,
							liveDraft,
						);
					}
				}
			} else if (
				!isEditingNow &&
				!hadEditingInScope &&
				liveDraft.content.trim().length > 0
			) {
				session.stashAnonymousRecovery({
					content: liveDraft.content,
					mentionEntities: liveDraft.mentionEntities,
					originRoomId: action.prevScope.roomId,
					originThreadUid: action.prevScope.threadUid,
					sessionOwnerKey: "",
				});
			}

			if (isEditingNow) {
				restoreScopeAttachmentsOnly(
					action.nextScope.ownerKey,
					action.nextScope.roomId,
					action.nextScope.threadUid,
				);
			} else {
				loadScopeDraft(
					action.nextScope.ownerKey,
					action.nextScope.roomId,
					action.nextScope.threadUid,
				);
			}
		});
	}
});

$effect(() => {
	if (!isThreadMode) return;
	const roomId = effectiveRoomId;
	const rootUid = threadRootUid;
	if (!roomId || !rootUid) return;
	return session.registerActiveThreadComposerContext({
		roomId,
		threadRootUid: rootUid,
	});
});

$effect(() => {
	hadEditingInScope = Boolean(editingMessage);
});

$effect(() => {
	if (!isThreadMode || (activePopover === "none" && !mentionMenuOpen)) return;
	const handleOutsidePointer = (e: PointerEvent) => {
		const target = e.target;
		if (target instanceof Node && !dockEl?.contains(target)) {
			closePopovers();
		}
	};
	const handleDocEscape = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			e.stopPropagation();
			closePopovers();
		}
	};
	document.addEventListener("pointerdown", handleOutsidePointer);
	document.addEventListener("keydown", handleDocEscape);
	return () => {
		document.removeEventListener("pointerdown", handleOutsidePointer);
		document.removeEventListener("keydown", handleDocEscape);
	};
});

onMount(() => {
	imageQuality = loadChatImageQuality();
	isAndroidDevice = /Android/i.test(navigator.userAgent);
	const coarseQuery = window.matchMedia("(pointer: coarse)");
	const anyCoarseQuery = window.matchMedia("(any-pointer: coarse)");
	const syncPointerCapabilities = () => {
		hasCoarsePointer = coarseQuery.matches;
		hasAnyCoarsePointer = anyCoarseQuery.matches;
	};
	syncPointerCapabilities();
	coarseQuery.addEventListener("change", syncPointerCapabilities);
	anyCoarseQuery.addEventListener("change", syncPointerCapabilities);
	const spriteImg = new Image();
	spriteImg.src = LOTTIE_SPRITE_URL;
	return () => {
		if (
			isThreadMode &&
			lastComposerScope !== null &&
			!lastComposerScope.ownerKey &&
			!activeUserKey &&
			!session.isDisposed &&
			!editingMessage &&
			!hadEditingInScope
		) {
			const unmountDraft = inputEl
				? readChatComposer(inputEl)
				: { content: inputText, mentionEntities: inputMentionEntities };
			if (unmountDraft.content.trim().length > 0) {
				session.stashAnonymousRecovery({
					content: unmountDraft.content,
					mentionEntities: unmountDraft.mentionEntities,
					originRoomId: lastComposerScope.roomId,
					originThreadUid: lastComposerScope.threadUid,
					sessionOwnerKey: "",
				});
			}
		} else if (
			!isThreadMode &&
			lastComposerScope !== null &&
			lastComposerScope.ownerKey &&
			lastComposerScope.ownerKey === activeUserKey &&
			!editingMessage &&
			!hadEditingInScope
		) {
			const unmountDraft = inputEl
				? readChatComposer(inputEl)
				: { content: inputText, mentionEntities: inputMentionEntities };
			if (hasEffectiveChatDraftText(unmountDraft)) {
				saveRoomDraft(
					lastComposerScope.ownerKey,
					lastComposerScope.roomId,
					unmountDraft,
				);
			}
		}
		composerEpoch += 1;
		sendUploadSeq += 1;
		inflightSendBatch = null;
		coarseQuery.removeEventListener("change", syncPointerCapabilities);
		anyCoarseQuery.removeEventListener("change", syncPointerCapabilities);
		if (typingTimer) {
			clearTimeout(typingTimer);
			typingTimer = null;
		}
	};
});
</script>

<svelte:window onclick={handleWindowClickToDismissKeyboard} />

<!-- 统一底部输入停靠区 -->
<div
  bind:this={dockEl}
  class="chat-input-dock"
  ondragenter={handleInputBgDragEnter}
  ondragover={handleInputBgDragOver}
  ondragleave={handleInputBgDragLeave}
  ondrop={(e) => void handleInputBgDrop(e)}
>
  <div class="chat-panel-bg-layer" aria-hidden="true">
    {#if inputBgUrl}
      <img
        src={inputBgUrl}
        alt=""
        loading="eager"
        fetchpriority="low"
        decoding="async"
        class="chat-panel-bg-img"
        use:trackBgImgAspectRatio={inputBgUrl}
        style:display={theme.failedPanelBg.input ? "none" : undefined}
        onerror={() => theme.markPanelBgFailed("input")}
      />
    {/if}
    <div class="chat-panel-bg-scrim"></div>
  </div>
  {#if import.meta.env.DEV && inputDragActive}
    <div class="chat-panel-dev-drop-overlay" role="presentation">
      <div class="chat-panel-dev-drop-box">
        <span class="text-xs font-bold text-[var(--skin-accent)]">松开替换为输入框壁纸</span>
        <span class="text-[11px] text-[var(--chat-meta-color)]">仅本地开发预览</span>
      </div>
    </div>
  {/if}
  {#if composerPickerMounted}
    <div
      data-chat-floating
      use:positionChatFloating={{
        enabled: activePopover === "emoji",
        placement: "top-start",
        gap: 8,
        canFlip: false,
        hideWhenReferenceHidden: false,
      }}
      class="chat-emoji-popover chat-sticker-popover chat-composer-picker"
    >
      <ChatStickerPicker
        variant="composer"
        open={activePopover === "emoji"}
        stickerPacks={room.stickerPacks}
        chatServerUrl={config.normalizedChatServer}
        onSelect={onSelectEmojiOrSticker}
        onClose={() => {
          activePopover = "none";
          if (!usesSoftKeyboard()) focusInput(false);
        }}
      />
    </div>
  {/if}

  {#if sharePopoverMounted}
    <div
      data-chat-floating
      use:positionChatFloating={{
        enabled: activePopover === "share",
        reference: shareTriggerEl,
        placement: "top-start",
        gap: 8,
        canFlip: false,
        hideWhenReferenceHidden: false,
      }}
      class="chat-share-popover"
    >
      {#if ChatShareModalComp}
        <ChatShareModalComp
          open={activePopover === "share"}
          onClose={() => {
            activePopover = "none";
            if (!usesSoftKeyboard()) focusInput(false);
          }}
          onShare={handleShareBlogContent}
        />
      {:else if activePopover === "share"}
        <div
          class="chat-share-popover-content flex flex-col flex-1 min-h-0 items-center justify-center p-6 text-xs text-[var(--chat-meta-color)] gap-2 select-none"
          role="dialog"
          tabindex="-1"
          aria-label="分享文章、说说、友链与朋友圈"
          onclick={(e) => e.stopPropagation()}
          onkeydown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              activePopover = "none";
              if (!usesSoftKeyboard()) focusInput(false);
            }
          }}
        >
          {#if shareModalLoadError}
            <p class="m-0 text-rose-500">分享面板加载失败，请重试</p>
            <button
              type="button"
              class="px-3 py-1 rounded-lg bg-[var(--skin-accent)] text-[var(--skin-on-accent)] text-xs font-semibold border-none cursor-pointer"
              onclick={() => ensureShareModalLoaded(true)}
            >
              重新加载
            </button>
          {:else}
            <div class="w-5 h-5 rounded-full border-2 border-[var(--skin-accent)]/30 border-t-[var(--skin-accent)] animate-spin" aria-hidden="true"></div>
            <span>正在加载分享内容...</span>
          {/if}
        </div>
      {/if}
    </div>
  {/if}

  <!-- @ 选人弹窗 -->
  {#if mentionMenuOpen}
    <div data-chat-floating use:positionChatFloating={{ placement: "top-start", gap: 8 }} class="chat-mention-autocomplete custom-scrollbar" role="listbox" aria-label="选择要 @ 的成员">
      {#if filteredMentionCandidates.length === 0}
        <div class="px-2.5 py-2 text-[11px] text-[var(--chat-meta-color)]">
          没有找到匹配的成员
        </div>
      {:else}
        {#each filteredMentionCandidates as person, idx (person.userKey)}
          {@const isRoomMention = person.userKey === "room"}
          {@const isExt = !isRoomMention && isExternalMatrixIdentity(person)}
          {@const extOrigin = isExt ? resolveExternalOrigin({ name: person.name, userKey: person.userKey, badge: person.badge, site: person.site, siteUrl: person.siteUrl, url: person.url }, engine.effectiveInterconnectSites) : null}
          {@const displayPersonName = isRoomMention
            ? "全体成员"
            : isExt
              ? (extOrigin?.cleanName || stripSiteSuffix(person.name) || person.name)
              : (stripSiteSuffix(person.name) || person.name)}
          {@const personBadgeLabel = isRoomMention
            ? "全体成员"
            : isExt
              ? (extOrigin?.chatBadge || extOrigin?.siteName || extOrigin?.host || "外部站点")
              : localSiteName}
          {@const personBadgeType = isRoomMention ? "host" : "tag"}
          <button
            type="button"
            role="option"
            aria-selected={idx === mentionActiveIndex}
            title={isRoomMention ? "全体成员提醒" : `${formatCandidateMentionName(person)} (${person.userKey})`}
            class="chat-mention-ac-item {idx === mentionActiveIndex ? 'active' : ''}"
            onmouseenter={() => (mentionActiveIndex = idx)}
            onpointerdown={(event) => event.preventDefault()}
            onclick={() => selectMentionCandidate(person)}
          >
            <div class="chat-mention-col-user">
              <div class="relative shrink-0">
                {#if isRoomMention}
                  <div class="w-5 h-5 rounded-full bg-[var(--primary)]/15 text-[var(--primary)] flex items-center justify-center text-[10px] font-bold">
                    @
                  </div>
                {:else}
                  <ChatAvatar
                    src={person.avatar}
                    name={displayPersonName}
                    size="xs"
                    grayscale={!person.online}
                    mutedTone={!person.online}
                  />
                {/if}
                {#if person.online}
                  {@const mentionFallback = !isRoomMention && person.presenceMode === "fallback"}
                  {@const mentionAway = !isRoomMention && !mentionFallback && person.isFocused === false}
                  <span
                    class="chat-ac-status-dot {mentionFallback ? 'fallback' : mentionAway ? 'away' : 'online'}"
                    aria-hidden="true"
                  ></span>
                {/if}
              </div>
              <div class="min-w-0">
                <div class="text-xs font-medium truncate text-[var(--deep-text)] dark:text-white/90">
                  {displayPersonName}
                </div>
                {#if repeatedMentionLabels.has(formatCandidateMentionName(person))}
                  <div class="truncate text-[10px] text-[var(--chat-meta-color)]">{person.userKey}</div>
                {/if}
              </div>
              {#if person.customBadges && person.customBadges.length > 0}
                {#each person.customBadges as b (b.text)}
                  <span
                    class="chat-role-badge chat-role-badge--{b.color} scale-90 origin-left shrink-0"
                    style={b.color === 'site' && extOrigin?.site?.color ? `--site-badge-color: ${extOrigin.site.color};` : undefined}
                  >
                    {b.text}
                  </span>
                {/each}
              {/if}
            </div>

            <div class="chat-mention-col-site">
              <span class="chat-role-badge chat-role-badge--{personBadgeType} scale-90 origin-left truncate max-w-full text-left">
                {personBadgeLabel}
              </span>
            </div>

            <div class="chat-mention-col-status">
              {#if isRoomMention}
                <span class="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap text-left">
                  全体成员
                </span>
              {:else if person.online}
                {@const mentionFallbackLabel = person.presenceMode === "fallback"}
                {@const mentionAwayLabel = !mentionFallbackLabel && person.isFocused === false}
                <span
                  class="text-[11px] font-medium whitespace-nowrap text-left {mentionFallbackLabel
                    ? 'text-[var(--chat-meta-color)]'
                    : mentionAwayLabel
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'}"
                >
                  {mentionAwayLabel ? "离开" : "在线"}
                </span>
              {:else}
                <span class="text-[11px] text-[var(--chat-meta-color)] opacity-80 whitespace-nowrap text-left">
                  {formatOfflineTime(person.lastSeenAt)}
                </span>
              {/if}
            </div>
          </button>
        {/each}
      {/if}
    </div>
  {/if}

  <!-- 正在输入浮动提示条 -->
  {#if displayTypingUsers.length > 0}
    <div class="chat-typing-dock-indicator">
      <span class="chat-typing-dots">
        <span class="chat-typing-dot"></span>
        <span class="chat-typing-dot"></span>
        <span class="chat-typing-dot"></span>
      </span>
      <span>{typingDisplayText}</span>
    </div>
  {/if}

  <!-- 统一一体化毛玻璃输入卡片 -->
  <div class="chat-composer">
    {#if activeAnonymousRecovery && normalizeChatDraftOwnerKey(activeAnonymousRecovery.sessionOwnerKey) === activeUserKey}
      {@const originRoomLabel = room.getRoomDisplayName(activeAnonymousRecovery.originRoomId)}
      {@const recoveryScopeHint = activeAnonymousRecovery.originThreadUid
        ? `#${originRoomLabel} 原线程`
        : `#${originRoomLabel}`}
      {@const isSavedDraftRecovery = activeAnonymousRecovery.source === "saved-draft"}
      {@const recoveryPrefix = activeUserKey ? "登录前" : "切换频道前"}
      <div
        class="chat-reply-bar flex-wrap gap-y-1.5"
        role="status"
        aria-live="polite"
        data-chat-anonymous-recovery="true"
        data-chat-recovery-source={activeAnonymousRecovery.source ?? "anonymous"}
      >
        <div class="chat-reply-bar-main">
          <span class="chat-reply-bar-label">
            {#if isSavedDraftRecovery}
              {#if isAnonymousRecoveryInOriginContext}
                当前账号在该频道留有已保存草稿
              {:else}
                当前账号在原频道（{recoveryScopeHint}）留有已保存草稿
              {/if}
            {:else if isAnonymousRecoveryInOriginContext}
              {recoveryPrefix}留有未发送草稿
            {:else}
              {recoveryPrefix}在原频道（{recoveryScopeHint}）留有未发送草稿
            {/if}
          </span>
          <span class="chat-reply-bar-text">{activeAnonymousRecovery.content}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          {#if isAnonymousRecoveryInOriginContext && !editingMessage}
            <button
              type="button"
              class="px-2 py-0.5 rounded-md border-none bg-[var(--skin-accent)] text-[var(--skin-on-accent)] text-[11px] font-semibold cursor-pointer"
              onclick={handleRestoreAnonymousRecovery}
            >
              {hasExistingInputDraft ? "追加到末尾" : "恢复到输入框"}
            </button>
          {/if}
          <button
            type="button"
            class="px-2 py-0.5 rounded-md border border-[var(--chat-divider-color)] bg-[var(--btn-regular-bg)] text-[var(--deep-text)] text-[11px] font-medium cursor-pointer"
            onclick={() => void handleCopyAnonymousRecovery()}
          >
            复制原文字
          </button>
          <button
            type="button"
            class="px-2 py-0.5 rounded-md border-none bg-transparent text-[var(--chat-meta-color)] hover:text-[var(--deep-text)] text-[11px] cursor-pointer"
            onclick={handleDismissAnonymousRecovery}
          >
            忽略
          </button>
        </div>
      </div>
    {/if}

    {#if editingMessage}
      <div class="chat-reply-bar">
        <div class="chat-reply-bar-main">
          <span class="chat-reply-bar-label font-bold text-[var(--skin-accent)]">编辑消息</span>
          <span class="chat-reply-bar-text">{editingMessage.content}</span>
        </div>
        <button
          type="button"
          class="chat-reply-bar-close"
          aria-label="取消编辑"
          onclick={() => {
            onClearEdit();
            clearInput();
            loadScopeDraft(activeUserKey, effectiveRoomId, threadRootUid, {
              ignoreEditingGuard: true,
            });
          }}
        >
          ×
        </button>
      </div>
    {/if}

    {#if replyingTo}
      <div class="chat-reply-bar">
        <div class="chat-reply-bar-main">
          <span class="chat-reply-bar-label">回复 {stripSiteSuffix(replyingTo.name) || "用户"}</span>
          <span class="chat-reply-bar-text">
            {formatChatReplyPreview(
              replyingTo.content,
              room.stickerMap,
              getChatAttachmentKind(replyingTo.attachments),
              false,
              getChatAttachmentLabel(replyingTo.attachments, room.stickerMap),
            )}
          </span>
        </div>
        <button
          type="button"
          class="chat-reply-bar-close"
          aria-label="取消回复"
          onclick={onClearReply}
        >
          ×
        </button>
      </div>
    {/if}

    {#if pendingImages.length > 0 || isUploadingImage || isUploadingMedia || uploadError}
      <div class="chat-attachment-bar flex flex-wrap items-center gap-2 border-b border-black/5 dark:border-white/10">
        {#each pendingImages as att (att.localId)}
          {@const item = att.attachment}
          {#if item.type === "image"}
            <div class="relative w-14 h-14 rounded-lg overflow-hidden border border-[var(--chat-divider-color)] bg-black/10 shrink-0">
              <img src={item.url} alt="待发送图片" decoding="async" class="w-full h-full object-cover" />
              <button
                type="button"
                aria-label="移除图片"
                class="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white border-none text-[10px] leading-none flex items-center justify-center cursor-pointer"
                onclick={() => removePendingImage(att.localId)}
              >
                ×
              </button>
            </div>
          {:else}
            <div class="relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--skin-line)] bg-[var(--btn-regular-bg)] max-w-[14rem] shrink-0">
              <span class="text-base shrink-0">
                {item.type === "audio" ? "🎵" : item.type === "video" ? "🎬" : "📎"}
              </span>
              <div class="min-w-0 flex-1">
                <div class="text-xs font-medium truncate text-[var(--skin-text)]">{item.name || "附件"}</div>
                {#if item.size}
                  <div class="text-[10px] text-[var(--chat-meta-color)]">
                    {item.size > 1024 * 1024 ? `${(item.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(item.size / 1024)} KB`}
                  </div>
                {/if}
              </div>
              <button
                type="button"
                aria-label="移除附件"
                class="w-4 h-4 rounded-full bg-black/40 hover:bg-black/70 text-white border-none text-[10px] leading-none flex items-center justify-center cursor-pointer ml-1"
                onclick={() => removePendingImage(att.localId)}
              >
                ×
              </button>
            </div>
          {/if}
        {/each}
        {#if isUploadingImage || isUploadingMedia}
          <span class="text-xs text-[var(--chat-accent-text)] animate-pulse">附件上传中...</span>
        {/if}
        {#if uploadError}
          <span class="text-xs text-red-500">{uploadError}</span>
        {/if}
        {#if hasPendingImage || uploadNote}
          <div class="chat-attach-meta">
            <span class="chat-upload-note">{uploadError || isUploadingImage ? "" : uploadNote}</span>
            {#if hasPendingImage}
              <label class="chat-original-check">
                <input
                  type="checkbox"
                  checked={imageQuality === "original"}
                  disabled={isUploadingImage || isSendingAttachments}
                  onchange={() => toggleImageQuality()}
                />
                <span>原图发送</span>
              </label>
            {/if}
          </div>
        {/if}
      </div>
    {/if}

    {#if isPreviewingMarkdown}
      <div
        class="chat-input-preview-box custom-scrollbar"
        tabindex="0"
        role="region"
        aria-label="Markdown 实时预览区域"
        onkeydown={(e) => {
          if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
            e.preventDefault();
            toggleMarkdownPreview();
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            toggleMarkdownPreview();
            return;
          }
          if (e.key === "Enter") {
            const isCtrlEnterSend = session.sendKeyMode === "ctrl-enter";
            if (isCtrlEnterSend ? (e.ctrlKey || e.metaKey) : !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }
        }}
      >
        <div class="chat-input-preview-header">
          <span class="chat-input-preview-badge">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            Markdown 实时预览
          </span>
          <div class="flex items-center gap-2">
            <span class="hidden md:inline text-[0.6875rem] text-[var(--chat-meta-color)]">
              {session.sendKeyMode === "ctrl-enter"
                ? "按 Ctrl+Enter 直接发送 · 按 Esc / Ctrl+P 返回编辑"
                : "按 Enter 直接发送 · 按 Esc / Ctrl+P 返回编辑"}
            </span>
            <button
              type="button"
              class="chat-input-preview-close"
              onclick={toggleMarkdownPreview}
              title="返回编辑"
            >
              返回编辑
            </button>
          </div>
        </div>
        <div class="chat-input-preview-body">
          {#if inputText.trim().length > 0}
            <ChatMarkdownContent
              content={inputText}
              stickerMap={room.stickerMap}
              mentionEntities={inputMentionEntities}
              currentUserKey={session.currentUser?.userKey}
              chatServerUrl={config.normalizedChatServer}
            />
          {:else}
            <div class="text-xs text-[var(--chat-meta-color)] italic py-3 select-none">
              当前暂无文字内容。在输入框编写 Markdown 语法后可在此实时预览效果。
            </div>
          {/if}
        </div>
      </div>
    {/if}

    <div
      bind:this={inputEl}
      contenteditable="true"
      role="textbox"
      aria-label="聊天消息"
      aria-multiline="true"
      enterkeyhint={isSoftKeyboardDevice || session.sendKeyMode === "ctrl-enter" ? "enter" : "send"}
      tabindex="0"
      data-empty={isInputEmpty ? "true" : undefined}
      data-placeholder={isThreadMode
        ? session.currentUser
          ? "在此线程中回复，输入 @ 可选人..."
          : "在线程中回复（发送前需先登录）..."
        : session.currentUser
          ? `以 ${session.currentUser.name} 的身份在 #${room.activeMeta.name} 说点什么...`
          : `在 #${room.activeMeta.name} 中说点什么（发送前需先登录）...`}
      class="chat-input-box custom-scrollbar {isPreviewingMarkdown ? 'hidden' : ''}"
      oncompositionstart={handleCompositionStart}
      oncompositionend={handleCompositionEnd}
      onbeforeinput={handleBeforeInput}
      oninput={syncInputState}
      onfocus={handleInputActivate}
      onpointerdown={handleInputActivate}
      onclick={syncInputState}
      onblur={() => {
        isComposing = false;
        if (!inputText.trim() && !inputEl?.querySelector(".chat-mention-pill")) {
          isInputEmpty = true;
          if (inputEl) {
            inputEl.innerHTML = "";
            inputEl.dataset.empty = "true";
          }
        }
      }}
      onkeyup={(e) => {
        if (
          isComposing ||
          e.isComposing ||
          e.key === "Process" ||
          e.keyCode === 229
        ) {
          return;
        }
        if (
          e.key !== "ArrowUp" &&
          e.key !== "ArrowDown" &&
          e.key !== "Enter" &&
          e.key !== "Tab" &&
          e.key !== "Escape"
        ) {
          syncInputState();
        }
      }}
      onkeydown={handleKeydown}
      onpaste={handlePaste}
    ></div>

    <div class="chat-input-toolbar flex items-center justify-between gap-2" onmousedowncapture={keepComposerFocus}>
      <div class="flex items-center gap-0.5 sm:gap-1.5 md:gap-1 shrink-0">
        <ChatTooltip text="表情与贴纸" align="left">
          <button
            type="button"
            class="chat-tool-btn {activePopover === 'emoji' ? 'text-[var(--primary)] bg-[var(--btn-plain-bg-hover)]' : ''}"
            aria-label="表情与贴纸"
            aria-expanded={activePopover === "emoji"}
            aria-haspopup="dialog"
            onclick={() => {
              if (!session.currentUser) {
                session.openAuthModal();
                return;
              }
              if (activePopover !== "emoji") {
                dismissSoftKeyboard(true);
                mentionMenuOpen = false;
                if (isPreviewingMarkdown) isPreviewingMarkdown = false;
              }
              composerPickerMounted = true;
              activePopover = activePopover === "emoji" ? "none" : "emoji";
            }}
          >
            <svg class="w-5 h-5 md:w-[1.15rem] md:h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M8 14s1.5 2 4 2 4-2 4-2" />
              <line x1="9" y1="9" x2="9.01" y2="9" />
              <line x1="15" y1="9" x2="15.01" y2="9" />
            </svg>
          </button>
        </ChatTooltip>

        {#if isAndroidDevice}
          <ChatTooltip text="从相册选择图片或视频" class="chat-mobile-only">
            <label
              class="chat-tool-btn relative cursor-pointer {isUploadingImage || isUploadingMedia ? 'opacity-50 pointer-events-none' : ''}"
              aria-label="从相册选择图片或视频"
              onclick={(event) => openAttachmentPicker(event, galleryFileInputEl)}
            >
              <input
                bind:this={galleryFileInputEl}
                type="file"
                tabindex="-1"
                accept="image/*,video/*"
                multiple
                disabled={isUploadingImage || isUploadingMedia}
                class="sr-only"
                onchange={(e) => {
                  if (document.activeElement === e.currentTarget) {
                    e.currentTarget.blur();
                  }
                  if (e.currentTarget.files) {
                    void processMediaFiles(e.currentTarget.files);
                  }
                }}
              />
              <svg class="w-5 h-5 md:w-[1.15rem] md:h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <polyline points="21 15 16 10 5 21" />
              </svg>
            </label>
          </ChatTooltip>
        {/if}
        <ChatTooltip text="发送图片或附件">
          <label
            class="chat-tool-btn relative cursor-pointer {isUploadingImage || isUploadingMedia ? 'opacity-50 pointer-events-none' : ''}"
            aria-label="发送图片或附件"
            onclick={(event) => openAttachmentPicker(event, mediaFileInputEl)}
          >
            <input
              bind:this={mediaFileInputEl}
              type="file"
              tabindex="-1"
              multiple
              disabled={isUploadingImage || isUploadingMedia}
              class="sr-only"
              onchange={(e) => {
                if (document.activeElement === e.currentTarget) {
                  e.currentTarget.blur();
                }
                if (e.currentTarget.files) {
                  void processMediaFiles(e.currentTarget.files);
                }
              }}
            />
            <svg class="w-5 h-5 md:w-[1.15rem] md:h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </label>
        </ChatTooltip>

        <ChatTooltip text="分享文章、说说、友链与朋友圈">
          <button
            bind:this={shareTriggerEl}
            type="button"
            class="chat-tool-btn {activePopover === 'share' ? 'text-[var(--primary)] bg-[var(--btn-plain-bg-hover)]' : ''}"
            aria-label="分享文章、说说、友链与朋友圈"
            aria-expanded={activePopover === "share"}
            aria-haspopup="dialog"
            onpointerenter={() => {
              ensureShareModalLoaded(true);
              sharePopoverMounted = true;
            }}
            onfocus={() => {
              ensureShareModalLoaded(true);
              sharePopoverMounted = true;
            }}
            onclick={() => {
              if (!session.currentUser) {
                session.openAuthModal();
                return;
              }
              if (activePopover !== "share") {
                dismissSoftKeyboard(false);
                mentionMenuOpen = false;
              }
              ensureShareModalLoaded(true);
              sharePopoverMounted = true;
              activePopover = activePopover === "share" ? "none" : "share";
            }}
          >
            <svg class="w-5 h-5 md:w-[1.15rem] md:h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2" />
              <path d="M18 14h-8" />
              <path d="M15 18h-5" />
              <rect width="8" height="4" x="10" y="6" rx="1" />
            </svg>
          </button>
        </ChatTooltip>

        {#if !isThreadMode}
          <ChatTooltip text="发起投票">
            <button
              type="button"
              class="chat-tool-btn"
              aria-label="发起投票"
              onclick={() => {
                if (!session.currentUser) {
                  session.openAuthModal();
                  return;
                }
                activePopover = "none";
                mentionMenuOpen = false;
                dismissSoftKeyboard(false);
                session.showPollCreateModal = true;
              }}
            >
              <svg class="w-5 h-5 md:w-[1.15rem] md:h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 3v18h18" />
                <rect x="7" y="10" width="3" height="8" rx="1" />
                <rect x="13" y="5" width="3" height="13" rx="1" />
                <rect x="19" y="13" width="3" height="5" rx="1" />
              </svg>
            </button>
          </ChatTooltip>
        {/if}

        <ChatTooltip text={isPreviewingMarkdown ? "切回编辑 (Ctrl+P)" : "预览 Markdown (Ctrl+P)"}>
          <button
            type="button"
            class="chat-tool-btn {isPreviewingMarkdown ? 'text-[var(--primary)] bg-[var(--btn-plain-bg-hover)]' : ''}"
            aria-label={isPreviewingMarkdown ? "切回文本编辑" : "预览 Markdown"}
            onclick={toggleMarkdownPreview}
          >
            {#if isPreviewingMarkdown}
              <svg class="w-5 h-5 md:w-[1.15rem] md:h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
            {:else}
              <svg class="w-5 h-5 md:w-[1.15rem] md:h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            {/if}
          </button>
        </ChatTooltip>
      </div>

      <div class="flex items-center gap-1.5 md:gap-2 shrink-0">
        {#if !isThreadMode}
          <span class="hidden xl:inline text-[0.6875rem] text-[var(--chat-meta-color)] select-none">
            {#if session.currentUser}
              {session.sendKeyMode === "ctrl-enter"
                ? "Ctrl+Enter 发送 · Enter 换行 · 支持 Markdown 与粘贴图片"
                : "Enter 发送 · Shift+Enter 换行 · 支持 Markdown 与粘贴图片"}
            {:else}
              发送消息前需先登录或填写访客信息
            {/if}
          </span>
        {/if}
        <button
          type="button"
          class="chat-send-btn h-9.5! md:h-8! px-3.5! sm:px-4.5! md:px-4! text-[13.5px]! md:text-xs! rounded-xl! md:rounded-lg! shrink-0"
          disabled={isUploadingImage || isUploadingMedia || isSendingAttachments}
          onclick={() => void handleSend()}
        >
          <span>{isSendingAttachments ? "上传中" : "发送"}</span>
          <svg class="w-4 h-4 md:w-3.5 md:h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</div>
