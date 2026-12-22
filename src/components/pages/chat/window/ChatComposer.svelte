<script module lang="ts">
import type { ChatDraft } from "../chatMentions";
import type { ImageAttachment } from "../chatTypes";

interface ThreadComposerDraftEntry {
	draft: ChatDraft;
	pendingImages: ImageAttachment[];
	pendingImageSources: Map<string, { file: File; prefer: "waline" | "chat" }>;
}

const threadComposerDrafts = new Map<string, ThreadComposerDraftEntry>();

type ChatShareModalComponent =
	typeof import("../ChatShareModal.svelte").default;
let cachedShareModalComp: ChatShareModalComponent | null = null;
let cachedPreloadShareData: (() => void) | null = null;
let inflightShareModalImport: Promise<ChatShareModalComponent> | null = null;
</script>

<script lang="ts">
import { onMount, tick } from "svelte";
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
let pendingImages = $state<ImageAttachment[]>([]);
let isUploadingImage = $state(false);
let isUploadingMedia = $state(false);
let isSendingAttachments = $state(false);
let isPreviewingMarkdown = $state(false);
let isAndroidDevice = $state(false);
let uploadError = $state("");
let uploadNote = $state("");
let imageQuality = $state<ChatImageQuality>("compressed");
let inputDragActive = $state(false);
let activePopover = $state<"none" | "emoji" | "share">("none");
let pendingPopover = $state<"none" | "emoji" | "share">("none");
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
let inputDragCounter = 0;
let mentionSavedRange: Range | null = null;
let emojiRange: Range | null = null;
let lastMentionSeq = 0;
let isComposing = false;
let lastCompositionEndAt = 0;
let pendingPopoverCleanup: (() => void) | null = null;
let pendingImageSources = new Map<
	string,
	{ file: File; prefer: "waline" | "chat" }
>();

const isThreadMode = $derived(Boolean(threadRootUid));
const effectiveRoomId = $derived(threadRoomId || room.currentRoom);
const isSoftKeyboardDevice = $derived(
	hasCoarsePointer || (session.isMobileLayout && hasAnyCoarsePointer),
);
const isEmojiPopoverActive = $derived(
	activePopover === "emoji" || pendingPopover === "emoji",
);
const isSharePopoverActive = $derived(
	activePopover === "share" || pendingPopover === "share",
);

const hasPendingImage = $derived(
	pendingImages.some((att) => att.type === "image"),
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

function getDraftStorageKey(rId: string): string {
	return `chat_input_draft:${rId || "chat"}`;
}

function saveRoomDraft(rId: string, draft: ChatDraft): void {
	if (typeof window === "undefined" || !rId || editingMessage) return;
	const key = getDraftStorageKey(rId);
	if (!draft.content.trim()) {
		try {
			localStorage.removeItem(key);
		} catch {}
	} else {
		try {
			localStorage.setItem(key, JSON.stringify({ version: 2, ...draft }));
		} catch {}
	}
}

function loadRoomDraft(rId: string): void {
	if (typeof window === "undefined" || !rId) return;
	try {
		const saved = localStorage.getItem(getDraftStorageKey(rId));
		if (saved?.trim()) {
			let draft: ChatDraft = { content: saved, mentionEntities: [] };
			try {
				const parsed = JSON.parse(saved);
				if (
					parsed?.version === 2 &&
					typeof parsed.content === "string" &&
					Array.isArray(parsed.mentionEntities)
				) {
					draft = parsed;
				}
			} catch {}
			setInputDraft(draft, false);
		} else if (inputEl && !editingMessage) {
			clearInput();
		}
	} catch {}
}

function clearRoomDraft(rId: string): void {
	if (typeof window === "undefined" || !rId) return;
	try {
		localStorage.removeItem(getDraftStorageKey(rId));
	} catch {}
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

function loadScopeDraft(scopeRoomId: string, scopeThreadUid: string): void {
	if (scopeThreadUid) {
		const cached = threadComposerDrafts.get(`${scopeRoomId}:${scopeThreadUid}`);
		if (cached) {
			pendingImages = [...cached.pendingImages];
			pendingImageSources = new Map(cached.pendingImageSources);
			uploadNote = describePendingImages();
			uploadError = "";
			if (cached.draft.content || cached.draft.mentionEntities.length > 0) {
				setInputDraft(cached.draft, false);
			} else if (inputEl && !editingMessage) {
				clearInput();
			}
		} else {
			pendingImages = [];
			pendingImageSources = new Map();
			uploadNote = "";
			uploadError = "";
			if (inputEl && !editingMessage) clearInput();
		}
		return;
	}
	loadRoomDraft(scopeRoomId);
}

function saveThreadDraft(scopeKey: string): void {
	if (!scopeKey || editingMessage || !inputEl) return;
	const draft = readChatComposer(inputEl);
	if (
		draft.content.trim() ||
		draft.mentionEntities.length > 0 ||
		pendingImages.length > 0
	) {
		threadComposerDrafts.set(scopeKey, {
			draft,
			pendingImages: [...pendingImages],
			pendingImageSources: new Map(pendingImageSources),
		});
	} else {
		threadComposerDrafts.delete(scopeKey);
	}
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
	if (mentionMenuOpen) {
		cancelPendingPopover();
		activePopover = "none";
	}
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

function syncInputState(): void {
	if (!inputEl) return;
	if (document.activeElement === inputEl) {
		emojiRange = null;
	}
	const draft = readChatComposer(inputEl);
	inputText = draft.content;
	inputMentionEntities = draft.mentionEntities;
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
		if (!isComposing && isBrowserBlankPlaceholder && inputEl.innerHTML !== "") {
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
	} else {
		triggerTyping();
	}
	if (isThreadMode) {
		saveThreadDraft(`${effectiveRoomId}:${threadRootUid}`);
	} else {
		saveRoomDraft(room.currentRoom, draft);
	}
	if (!isComposing) {
		syncMentionTrigger();
	}
}

function scrollCaretIntoInputBox(): void {
	if (!inputEl || inputEl.scrollHeight <= inputEl.clientHeight + 1) return;
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0) return;
	const range = sel.getRangeAt(0);
	if (!inputEl.contains(range.commonAncestorContainer)) return;
	const caretRect = range.getBoundingClientRect();
	const boxRect = inputEl.getBoundingClientRect();
	if (caretRect.height <= 0 && caretRect.top === 0) {
		inputEl.scrollTop = inputEl.scrollHeight;
		return;
	}
	const pad = 10;
	if (caretRect.bottom + pad > boxRect.bottom) {
		inputEl.scrollTop += caretRect.bottom + pad - boxRect.bottom;
	} else if (caretRect.top - pad < boxRect.top) {
		inputEl.scrollTop -= boxRect.top - (caretRect.top - pad);
	}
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
		scrollCaretIntoInputBox();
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

export function setInputDraft(draft: ChatDraft, shouldFocus = true): void {
	if (!inputEl) return;
	emojiRange = null;
	writeChatComposer(inputEl, draft);
	syncInputState();
	if (shouldFocus) focusInput(true);
}

export function clearInput(): void {
	isComposing = false;
	isInputEmpty = true;
	inputText = "";
	inputMentionEntities = [];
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

function cancelPendingPopover(): void {
	if (pendingPopoverCleanup) {
		pendingPopoverCleanup();
		pendingPopoverCleanup = null;
	}
	pendingPopover = "none";
}

export function closePopovers(): void {
	cancelPendingPopover();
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
	const images = pendingImages.filter((att) => att.type === "image");
	if (images.length === 0) return "";
	let original = 0;
	let output = 0;
	for (const att of images) {
		original += pendingImageSources.get(att.url)?.file.size ?? att.size ?? 0;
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
): Promise<{
	attachment: ImageAttachment;
	originalSize: number;
	outputSize: number;
}> {
	const prepared = await prepareChatImageForSend(file, quality);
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

async function uploadPendingOriginals(): Promise<ImageAttachment[]> {
	const uploaded: ImageAttachment[] = [];
	for (const att of pendingImages) {
		const source =
			att.type === "image" ? pendingImageSources.get(att.url) : null;
		if (!source) {
			uploaded.push(att);
			continue;
		}
		const result = await uploadImageAttachment(
			source.file,
			source.prefer,
			"original",
		);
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

	uploadError = "";
	uploadNote = "";
	isUploadingImage = true;
	try {
		for (const file of list.slice(0, remaining)) {
			const result = await uploadImageAttachment(file, "waline");
			pendingImages = [...pendingImages, result.attachment];
			pendingImageSources.set(result.attachment.url, {
				file,
				prefer: "waline",
			});
			uploadNote = describePendingImages();
		}
		if (isThreadMode) {
			saveThreadDraft(`${effectiveRoomId}:${threadRootUid}`);
		}
	} catch (err) {
		uploadError = err instanceof Error ? err.message : "图片上传失败";
	} finally {
		isUploadingImage = false;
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
	if (list.length === 0) return;

	const MAX_FILE_SIZE = 100 * 1024 * 1024;
	const oversized = list.find((f) => f.size > MAX_FILE_SIZE);
	if (oversized) {
		uploadError = `文件“${oversized.name}”超过 100MB 上传限制`;
		if (mediaFileInputEl) {
			mediaFileInputEl.value = "";
		}
		if (galleryFileInputEl) {
			galleryFileInputEl.value = "";
		}
		return;
	}

	const remaining = Math.max(0, 3 - pendingImages.length);
	if (remaining === 0) {
		uploadError = "单条消息最多附带 3 个附件";
		return;
	}

	uploadError = "";
	uploadNote = "";
	isUploadingMedia = true;
	const chatBase =
		config.normalizedChatServer || "https://chat-server.lengxiqwq.com";
	try {
		for (const file of list.slice(0, remaining)) {
			const isImage = file.type.startsWith("image/");
			const prepared = isImage
				? await prepareChatImageForSend(file, imageQuality)
				: null;
			const res = await uploadChatMedia(
				prepared?.file ?? file,
				chatBase,
				session.walineToken,
			);
			const attachment: ImageAttachment = {
				type: res.type,
				url: res.url,
				name: prepared?.file.name || res.name,
				size: res.size || prepared?.size,
				width: prepared?.width,
				height: prepared?.height,
			};
			pendingImages = [...pendingImages, attachment];
			if (isImage) {
				pendingImageSources.set(attachment.url, { file, prefer: "chat" });
				uploadNote = describePendingImages();
			}
		}
		if (isThreadMode) {
			saveThreadDraft(`${effectiveRoomId}:${threadRootUid}`);
		}
	} catch (err) {
		uploadError = err instanceof Error ? err.message : "附件上传失败";
	} finally {
		isUploadingMedia = false;
		if (mediaFileInputEl) {
			mediaFileInputEl.value = "";
		}
		if (galleryFileInputEl) {
			galleryFileInputEl.value = "";
		}
	}
}

function removePendingImage(index: number) {
	const removed = pendingImages[index];
	if (removed) {
		pendingImageSources.delete(removed.url);
	}
	pendingImages = pendingImages.filter((_, i) => i !== index);
	uploadNote = describePendingImages();
	if (isThreadMode) {
		saveThreadDraft(`${effectiveRoomId}:${threadRootUid}`);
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
		if (!session.currentUser) {
			dismissSoftKeyboard(false);
			session.openAuthModal();
		}
		return;
	}
	cancelPendingPopover();
	if (activePopover !== "none") activePopover = "none";
	mentionMenuOpen = false;
	// 仅在手机编辑中避免 label 把焦点转给隐藏的文件框，先收起软键盘再拉起选择器。
	if (input && event.target !== input && usesSoftKeyboard() && document.activeElement === inputEl) {
		event.preventDefault();
		inputEl?.blur();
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

function toggleComposerPopover(kind: "emoji" | "share") {
	if (!session.currentUser) {
		dismissSoftKeyboard(false);
		session.openAuthModal();
		return;
	}
	if (activePopover === kind || pendingPopover === kind) {
		cancelPendingPopover();
		activePopover = "none";
		return;
	}
	cancelPendingPopover();
	activePopover = "none";
	mentionMenuOpen = false;
	if (kind === "emoji" && isPreviewingMarkdown) {
		isPreviewingMarkdown = false;
	}
	if (kind === "emoji") {
		composerPickerMounted = true;
	} else {
		ensureShareModalLoaded(true);
		sharePopoverMounted = true;
	}

	const root =
		typeof document !== "undefined" ? document.documentElement : null;
	const keyboardCurrentlyOpen =
		usesSoftKeyboard() &&
		Boolean(root?.hasAttribute("data-chat-keyboard-open"));
	dismissSoftKeyboard(kind === "emoji");

	if (!keyboardCurrentlyOpen || !root?.hasAttribute("data-chat-keyboard-open")) {
		activePopover = kind;
		return;
	}

	// 软键盘正在收起时立即点亮按钮并预热组件，待键盘布局复位后一次性在底部展开浮层，消除半空两段跳变
	pendingPopover = kind;
	const commitOpen = () => {
		if (pendingPopover !== kind) return;
		cancelPendingPopover();
		if (document.activeElement === inputEl) return;
		activePopover = kind;
	};
	const observer = new MutationObserver(() => {
		if (!root.hasAttribute("data-chat-keyboard-open")) {
			commitOpen();
		}
	});
	observer.observe(root, {
		attributes: true,
		attributeFilter: ["data-chat-keyboard-open"],
	});
	const timer = window.setTimeout(commitOpen, 220);
	pendingPopoverCleanup = () => {
		observer.disconnect();
		window.clearTimeout(timer);
	};
}

function handleInputActivate() {
	emojiRange = null;
	cancelPendingPopover();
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
		isComposing = false;
		inputEl.blur();
	}
	const { content: trimmed, mentionEntities } = trimChatDraft({
		content: inputText,
		mentionEntities: inputMentionEntities,
	});
	if (!trimmed && pendingImages.length === 0) return;
	if (!session.currentUser) {
		dismissSoftKeyboard(false);
		session.openAuthModal();
		return;
	}

	if (!isThreadMode) {
		if (typingTimer) clearTimeout(typingTimer);
		engine.sendTyping(false);
		lastTypingSentAt = 0;
	}

	if (editingMessage) {
		engine.editMessage(editingMessage.msgUid, trimmed, mentionEntities);
		onClearEdit();
		clearInput();
		loadScopeDraft(effectiveRoomId, threadRootUid);
		pendingImages = [];
		pendingImageSources = new Map();
		uploadNote = "";
		onClearReply();
		return;
	}

	let attachments = pendingImages;
	if (
		imageQuality === "original" &&
		pendingImages.some(
			(att) => att.type === "image" && pendingImageSources.has(att.url),
		)
	) {
		isSendingAttachments = true;
		uploadError = "";
		uploadNote = "正在上传原图…";
		try {
			attachments = await uploadPendingOriginals();
		} catch (err) {
			uploadError = err instanceof Error ? err.message : "原图上传失败";
			uploadNote = describePendingImages();
			return;
		} finally {
			isSendingAttachments = false;
		}
	}

	const replyToUid = replyingTo?.msgUid || "";
	engine.sendMessage(
		trimmed,
		attachments,
		mentionEntities,
		replyToUid || undefined,
		threadRootUid || undefined,
	);
	onDidSend?.();
	clearInput();
	if (isThreadMode) {
		threadComposerDrafts.delete(`${effectiveRoomId}:${threadRootUid}`);
	} else {
		clearRoomDraft(room.currentRoom);
	}
	pendingImages = [];
	pendingImageSources = new Map();
	isPreviewingMarkdown = false;
	onClearReply();
	uploadError = "";
	uploadNote = "";
	imageQuality = "compressed";
	saveChatImageQuality(imageQuality);
	cancelPendingPopover();
	activePopover = "none";
}

function handleShareBlogContent(payload: string) {
	if (!session.currentUser) {
		dismissSoftKeyboard(false);
		session.openAuthModal();
		return;
	}
	const replyToUid = replyingTo?.msgUid || "";
	engine.sendMessage(
		payload,
		[],
		[],
		replyToUid || undefined,
		threadRootUid || undefined,
	);
	onDidSend?.();
	onClearReply();
}

function toggleMarkdownPreview() {
	cancelPendingPopover();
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
		if (activePopover !== "none" || pendingPopover !== "none") {
			e.preventDefault();
			e.stopPropagation();
			cancelPendingPopover();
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
			loadScopeDraft(effectiveRoomId, threadRootUid);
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
	await saveDevPanelWallpaperPreview("input", imageFile);
	session.showNotice(`已更新输入框壁纸预览：${imageFile.name}`);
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

let lastDraftScopeKey = "";
$effect(() => {
	const scopeRoomId = effectiveRoomId;
	const scopeThreadUid = threadRootUid;
	const scopeKey = scopeThreadUid
		? `thread:${scopeRoomId}:${scopeThreadUid}`
		: `room:${scopeRoomId}`;
	const el = inputEl;
	if (!el) return;
	if (scopeKey !== lastDraftScopeKey) {
		if (lastDraftScopeKey.startsWith("thread:")) {
			saveThreadDraft(lastDraftScopeKey.slice("thread:".length));
		}
		lastDraftScopeKey = scopeKey;
		if (!editingMessage) {
			loadScopeDraft(scopeRoomId, scopeThreadUid);
		}
	}
});

$effect(() => {
	if (
		!isThreadMode ||
		(activePopover === "none" && pendingPopover === "none" && !mentionMenuOpen)
	) {
		return;
	}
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
		coarseQuery.removeEventListener("change", syncPointerCapabilities);
		anyCoarseQuery.removeEventListener("change", syncPointerCapabilities);
		cancelPendingPopover();
		if (typingTimer) clearTimeout(typingTimer);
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
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="chat-composer" onmousedowncapture={keepComposerFocus}>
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
            loadScopeDraft(effectiveRoomId, threadRootUid);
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
        {#each pendingImages as att, idx (att.url)}
          {#if att.type === "image"}
            <div class="relative w-14 h-14 rounded-lg overflow-hidden border border-[var(--chat-divider-color)] bg-black/10 shrink-0">
              <img src={att.url} alt="待发送图片" decoding="async" class="w-full h-full object-cover" />
              <button
                type="button"
                aria-label="移除图片"
                class="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white border-none text-[10px] leading-none flex items-center justify-center cursor-pointer"
                onclick={() => removePendingImage(idx)}
              >
                ×
              </button>
            </div>
          {:else}
            <div class="relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--skin-line)] bg-[var(--btn-regular-bg)] max-w-[14rem] shrink-0">
              <span class="text-base shrink-0">
                {att.type === "audio" ? "🎵" : att.type === "video" ? "🎬" : "📎"}
              </span>
              <div class="min-w-0 flex-1">
                <div class="text-xs font-medium truncate text-[var(--skin-text)]">{att.name || "附件"}</div>
                {#if att.size}
                  <div class="text-[10px] text-[var(--chat-meta-color)]">
                    {att.size > 1024 * 1024 ? `${(att.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(att.size / 1024)} KB`}
                  </div>
                {/if}
              </div>
              <button
                type="button"
                aria-label="移除附件"
                class="w-4 h-4 rounded-full bg-black/40 hover:bg-black/70 text-white border-none text-[10px] leading-none flex items-center justify-center cursor-pointer ml-1"
                onclick={() => removePendingImage(idx)}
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

    <div class="chat-input-toolbar flex items-center justify-between gap-2">
      <div class="flex items-center gap-0.5 sm:gap-1.5 md:gap-1 shrink-0">
        <ChatTooltip text="表情与贴纸" align="left">
          <button
            type="button"
            class="chat-tool-btn {isEmojiPopoverActive ? 'text-[var(--primary)] bg-[var(--btn-plain-bg-hover)]' : ''}"
            aria-label="表情与贴纸"
            aria-expanded={isEmojiPopoverActive}
            aria-haspopup="dialog"
            onclick={() => toggleComposerPopover("emoji")}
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
                accept="image/*,video/*"
                multiple
                disabled={isUploadingImage || isUploadingMedia}
                class="sr-only"
                onchange={(e) => {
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
              multiple
              disabled={isUploadingImage || isUploadingMedia}
              class="sr-only"
              onchange={(e) => {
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
            class="chat-tool-btn {isSharePopoverActive ? 'text-[var(--primary)] bg-[var(--btn-plain-bg-hover)]' : ''}"
            aria-label="分享文章、说说、友链与朋友圈"
            aria-expanded={isSharePopoverActive}
            aria-haspopup="dialog"
            onpointerenter={() => {
              ensureShareModalLoaded(true);
              sharePopoverMounted = true;
            }}
            onfocus={() => {
              ensureShareModalLoaded(true);
              sharePopoverMounted = true;
            }}
            onclick={() => toggleComposerPopover("share")}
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
                  dismissSoftKeyboard(false);
                  session.openAuthModal();
                  return;
                }
                cancelPendingPopover();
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
