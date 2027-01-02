import { replaceCommittedPageUrl } from "@/core/selectionStore";
import type {
	InterconnectSite,
	InterconnectSiteConfig,
} from "@/types/chatConfig";
import {
	chatPushUnavailableReason,
	disableChatPush,
	enableChatPush,
	isIOSDevice,
	prepareChatPush,
	readChatPushSettings,
	requestNotificationPermission,
	supportsChatPush,
	testChatPush,
	updateChatPushMode,
} from "../chatPush";
import { formatSwipeBackdropAlpha } from "../chatSwipeDismiss";
import type {
	ChatDesktopNotificationMode,
	ChatMessageRecord,
	ChatSessionUser,
	ChatUserDetailSeed,
	ConnectionState,
	PlaylistSummary,
} from "../chatTypes";
import { readInitialCachedUser, resolveInitialAuth } from "../services/auth";
import { getOrCreateVisitorId } from "../services/format";
import {
	type AnonymousCrossScopeRecoveryEntry,
	type AnonymousCrossScopeRecoveryInput,
	type ChatRecoveryDraftSource,
	type ClearAnonymousRecoveryOptions,
	type ComposerThreadContextSnapshot,
	createAnonymousRecoveryStore,
	normalizeChatDraftOwnerKey,
	registerOwnerScopedCleanup,
} from "../window/chatDraftScope";

export type ChatThreadComposerContext = ComposerThreadContextSnapshot;

export type StatsDisplayMode = "center" | "modal";
export type ThreadDisplayMode = "panel" | "modal";
export type ChatSendKeyMode = "enter" | "ctrl-enter";
export type ChatInspectorPlacement = "none" | "split" | "center" | "modal";
export type ChatInspectorThreadRoute = {
	kind: "thread";
	roomId: string;
	rootUid: string;
	initialRoot: ChatMessageRecord | null;
	jumpUid: string;
};
export type ChatInspectorPinnedRoute = {
	kind: "pinned";
	roomId: string;
	focusUid: string;
};
/** 通用侧边扩展栏路由（当前接入线程回复与置顶消息，后续扩展搜索、媒体/附件浏览等） */
export type ChatInspectorRoute =
	| ChatInspectorThreadRoute
	| ChatInspectorPinnedRoute;
export type ChatNoticeTone =
	| "default"
	| "error"
	| "warning"
	| "success"
	| "share";
export type ChatAuthToken = { kind: "waline" | "guest"; token: string };

const STATS_MODE_STORAGE_KEY = "fireflyChatStatsMode";
const THREAD_MODE_STORAGE_KEY = "fireflyChatThreadMode";
const SEND_KEY_MODE_STORAGE_KEY = "fireflyChatSendKeyMode";
const MENTION_SOUND_STORAGE_KEY = "fireflyChatMentionSound";
const INSPECTOR_RATIO_STORAGE_KEY = "fireflyChatInspectorRatio";
const LEFT_PANEL_WIDTH_STORAGE_KEY = "fireflyChatLeftPanelWidth";
const RIGHT_PANEL_WIDTH_STORAGE_KEY = "fireflyChatRightPanelWidth";
const NOTIFICATION_MODE_STORAGE_KEY = "fireflyChatDesktopNotificationMode";
const NOTIFICATION_STORAGE_KEY = "fireflyChatDesktopNotification";

export const DEFAULT_INSPECTOR_SPLIT_RATIO = 0.4;
export const MIN_INSPECTOR_SPLIT_RATIO = 0.25;
export const MAX_INSPECTOR_SPLIT_RATIO = 0.62;
export const MIN_LEFT_PANEL_WIDTH = 240;
export const MAX_LEFT_PANEL_WIDTH = 520;
export const MIN_RIGHT_PANEL_WIDTH = 260;
export const MAX_RIGHT_PANEL_WIDTH = 600;

function clampPanelWidth(
	value: number,
	minWidth: number,
	maxWidth: number,
): number {
	return Math.min(maxWidth, Math.max(minWidth, Math.round(value)));
}

function loadStoredPanelWidth(
	storageKey: string,
	minWidth: number,
	maxWidth: number,
): number | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = localStorage.getItem(storageKey);
		if (raw !== null) {
			const parsed = Number(raw);
			if (Number.isFinite(parsed) && parsed > 0) {
				return clampPanelWidth(parsed, minWidth, maxWidth);
			}
		}
	} catch {
		// Ignore
	}
	return null;
}

function clampInspectorRatio(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_INSPECTOR_SPLIT_RATIO;
	return Math.min(
		MAX_INSPECTOR_SPLIT_RATIO,
		Math.max(MIN_INSPECTOR_SPLIT_RATIO, Math.round(value * 10000) / 10000),
	);
}

function loadStoredInspectorRatio(): number {
	if (typeof window === "undefined") return DEFAULT_INSPECTOR_SPLIT_RATIO;
	try {
		const raw = localStorage.getItem(INSPECTOR_RATIO_STORAGE_KEY);
		if (raw !== null) {
			const parsed = Number(raw);
			if (Number.isFinite(parsed)) return clampInspectorRatio(parsed);
		}
	} catch {
		// Ignore
	}
	return DEFAULT_INSPECTOR_SPLIT_RATIO;
}

function loadStoredStatsDisplayMode(): StatsDisplayMode {
	if (typeof window === "undefined") return "center";
	try {
		const raw = localStorage.getItem(STATS_MODE_STORAGE_KEY);
		if (raw === "center" || raw === "modal") return raw;
	} catch {
		// Ignore
	}
	return "center";
}

function loadStoredThreadDisplayMode(): ThreadDisplayMode {
	if (typeof window === "undefined") return "panel";
	try {
		const raw = localStorage.getItem(THREAD_MODE_STORAGE_KEY);
		if (raw === "panel" || raw === "modal") return raw;
	} catch {
		// Ignore
	}
	return "panel";
}

function loadStoredSendKeyMode(): ChatSendKeyMode {
	if (typeof window === "undefined") return "enter";
	try {
		const raw = localStorage.getItem(SEND_KEY_MODE_STORAGE_KEY);
		if (raw === "enter" || raw === "ctrl-enter") return raw;
	} catch {
		// Ignore
	}
	return "enter";
}

function loadStoredMentionSoundEnabled(): boolean {
	if (typeof window === "undefined") return true;
	try {
		const raw = localStorage.getItem(MENTION_SOUND_STORAGE_KEY);
		if (raw === "false") return false;
		if (raw === "true") return true;
	} catch {
		// Ignore
	}
	return true;
}

function cleanDocumentTitle(title: string): string {
	return (title || "")
		.replace(/^(\[(?:有人提到了你|提到了你)\]\s*)+/gu, "")
		.trim();
}

export function isDocumentActivelyVisibleAndFocused(): boolean {
	if (typeof document === "undefined") return false;
	if (document.hidden || document.visibilityState !== "visible") return false;
	if (typeof document.hasFocus === "function" && !document.hasFocus()) {
		return false;
	}
	return true;
}

export function isDocumentHidden(): boolean {
	if (typeof document === "undefined") return false;
	return document.hidden || document.visibilityState !== "visible";
}

export function pushTestStorageKey(userKey: string): string {
	return `fireflyChatPushTestUntil:${userKey}`;
}

export class ChatSessionStore {
	readonly splitLayoutBreakpoint: number = 1100;
	readonly inspectorFourColumnBreakpoint: number = 1480;
	readonly roomPanelId: string = "chat-room-panel";

	// Auth & session
	currentAuth: ChatAuthToken | null = $state.raw(resolveInitialAuth());
	currentUser: ChatSessionUser | null = $state(readInitialCachedUser());
	walineToken: string = $state(
		this.currentAuth?.kind === "waline" ? this.currentAuth.token : "",
	);
	connectionState: ConnectionState = $state("idle");
	isWindowFocused: boolean = $state(false);
	isIdleAway: boolean = $state(false);
	lastUserActivityAt: number = $state(Date.now());

	// Status sync
	pendingStatusUpdate: {
		requestId: string;
		userKey: string;
		status: string;
		sentOn?: WebSocket;
		saved?: boolean;
	} | null = $state.raw(null);
	statusSyncMessage: string = $state("");

	// Interconnect sites
	runtimeRemoteSites: InterconnectSiteConfig[] | null = $state(null);

	// Global toast / notice
	noticeText: string = $state("");
	noticeVisible: boolean = $state(false);
	noticeTone: ChatNoticeTone = $state("default");
	retryShare: (() => void) | null = $state(null);
	private noticeTimer: number | null = null;

	// Layout & drawers
	mobileDrawer: "none" | "room" | "music" = $state("none");
	isMobileLayout: boolean = $state(false);
	isTabletLayout: boolean = $state(false);
	stageContentRect: DOMRectReadOnly | undefined = $state(undefined);
	splitRoomOpen: boolean = $state(false);
	drawerDragTarget: "none" | "room" | "music" | "split-room" = $state("none");
	drawerDragX: number = $state(0);
	isDrawerDragging: boolean = $state(false);
	drawerDragProgress: number = $state(0);

	// Modals & overlays
	showProfileModal: boolean = $state(false);
	showAuthModal: boolean = $state(false);
	showUserDetailModal: boolean = $state(false);
	showPollCreateModal: boolean = $state(false);
	showRoomInfoModal: boolean = $state(false);
	showStatsModal: boolean = $state(false);
	showInterconnect: boolean = $state(false);
	statsOpenedFromRoomInfo: boolean = $state(false);
	centerViewMode: "chat" | "stats" = $state("chat");
	statsDisplayMode: StatsDisplayMode = $state(loadStoredStatsDisplayMode());
	statsModeExplicitInSession = false;
	statsUnreadCount: number = $state(0);
	threadDisplayMode: ThreadDisplayMode = $state(loadStoredThreadDisplayMode());
	threadModeOverride: ThreadDisplayMode | null = $state(null);
	sendKeyMode: ChatSendKeyMode = $state(loadStoredSendKeyMode());
	mentionSoundEnabled: boolean = $state(loadStoredMentionSoundEnabled());
	inspectorStack: ChatInspectorRoute[] = $state([]);
	inspectorUnreadMainCount: number = $state(0);
	inspectorSplitRatio: number = $state(loadStoredInspectorRatio());
	isInspectorResizing: boolean = $state(false);
	leftPanelWidth: number | null = $state(
		loadStoredPanelWidth(
			LEFT_PANEL_WIDTH_STORAGE_KEY,
			MIN_LEFT_PANEL_WIDTH,
			MAX_LEFT_PANEL_WIDTH,
		),
	);
	rightPanelWidth: number | null = $state(
		loadStoredPanelWidth(
			RIGHT_PANEL_WIDTH_STORAGE_KEY,
			MIN_RIGHT_PANEL_WIDTH,
			MAX_RIGHT_PANEL_WIDTH,
		),
	);
	isLeftPanelResizing: boolean = $state(false);
	isRightPanelResizing: boolean = $state(false);

	get isAnyPanelResizing(): boolean {
		return (
			this.isInspectorResizing ||
			this.isLeftPanelResizing ||
			this.isRightPanelResizing
		);
	}
	sourceModalMessage: ChatMessageRecord | null = $state(null);
	userDetailSeed: ChatUserDetailSeed | null = $state(null);
	externalPlaylistRequest:
		| { playlistId: string; seq: number; summary?: Partial<PlaylistSummary> }
		| undefined = $state(undefined);
	mentionEvent: { name: string; userKey?: string; seq: number } | undefined =
		$state(undefined);
	targetMessageUid: string = $state("");

	// Browser Push state
	pushSaving: boolean = $state(false);
	pushTesting: boolean = $state(false);
	pushTestUntil: number = $state(0);
	pushTestSeconds: number = $state(0);
	pushNeedsMigration: boolean = $state(false);
	desktopNotificationMode: ChatDesktopNotificationMode = $state("off");
	desktopNotificationPermission: NotificationPermission = $state("default");

	private preparedPush:
		| Awaited<ReturnType<typeof prepareChatPush>>
		| undefined = undefined;
	private pushPreparation:
		| Promise<Awaited<ReturnType<typeof prepareChatPush>>>
		| undefined = undefined;
	private pushOperation: Promise<void> | undefined = undefined;
	private pushLoggingOut = false;
	private pendingPushMode:
		| {
				server: string;
				auth: ChatAuthToken;
				userKey: string;
				mode: ChatDesktopNotificationMode;
		  }
		| undefined = undefined;

	private baseDocumentTitle = "";
	private mentionSeq = 0;
	private lastMentionSoundAt = 0;
	private mentionAudioCtx: AudioContext | null = null;
	private externalPlaylistSeq = 0;
	private pushCooldownTimer: ReturnType<typeof setTimeout> | undefined =
		undefined;
	private readonly anonymousRecoveryStore = createAnonymousRecoveryStore();
	private anonymousRecoveryRevision: number = $state(0);
	private unregisterAnonymousRecoveryCleanup: (() => void) | null = null;
	private activeThreadComposerToken: symbol | null = null;
	private _isDisposed = false;
	activeThreadComposerContext: ChatThreadComposerContext | null =
		$state.raw(null);

	private _anonymousRecoveryEntry: AnonymousCrossScopeRecoveryEntry | null =
		$derived.by(() => {
			void this.anonymousRecoveryRevision;
			const ownerKey = normalizeChatDraftOwnerKey(this.currentUser?.userKey);
			const entry = this.anonymousRecoveryStore.getForSession(ownerKey);
			if (!entry) return null;
			return normalizeChatDraftOwnerKey(entry.sessionOwnerKey) === ownerKey
				? entry
				: null;
		});

	constructor() {
		this.unregisterAnonymousRecoveryCleanup = registerOwnerScopedCleanup(
			(ownerKey) => {
				this.clearAnonymousRecoveryForOwner(ownerKey);
			},
		);
	}

	registerActiveThreadComposerContext(
		context: ChatThreadComposerContext,
	): () => void {
		const roomId = (context.roomId || "").trim();
		const threadRootUid = (context.threadRootUid || "").trim();
		if (!roomId || !threadRootUid) {
			return () => {};
		}
		const token = Symbol("chat-thread-composer");
		this.activeThreadComposerToken = token;
		this.activeThreadComposerContext = { roomId, threadRootUid };
		return () => {
			if (this.activeThreadComposerToken === token) {
				this.activeThreadComposerToken = null;
				this.activeThreadComposerContext = null;
			}
		};
	}

	get isDisposed(): boolean {
		return this._isDisposed;
	}

	get anonymousRecoveryEntry(): AnonymousCrossScopeRecoveryEntry | null {
		return this._anonymousRecoveryEntry;
	}

	stashAnonymousRecovery(
		entry: AnonymousCrossScopeRecoveryInput,
	): AnonymousCrossScopeRecoveryEntry | null {
		if (this._isDisposed) return null;
		const stashed = this.anonymousRecoveryStore.stash(entry);
		if (stashed) {
			this.anonymousRecoveryRevision += 1;
		}
		return stashed;
	}

	claimAnonymousRecoveryForOwner(ownerKey: string): number {
		if (this._isDisposed) return 0;
		const prevSize = this.anonymousRecoveryStore.size;
		const claimed =
			this.anonymousRecoveryStore.claimAnonymousEntriesForOwner(ownerKey);
		if (claimed > 0 || this.anonymousRecoveryStore.size !== prevSize) {
			this.anonymousRecoveryRevision += 1;
		}
		return claimed;
	}

	getAnonymousRecoveryForSession(
		ownerKey: string,
	): AnonymousCrossScopeRecoveryEntry | null {
		void this.anonymousRecoveryRevision;
		return this.anonymousRecoveryStore.getForSession(ownerKey);
	}

	findMatchingAnonymousRecovery(
		ownerKey: string,
		roomId: string,
		threadUid = "",
		source?: ChatRecoveryDraftSource,
	): AnonymousCrossScopeRecoveryEntry | null {
		void this.anonymousRecoveryRevision;
		return this.anonymousRecoveryStore.findMatchingContext(
			ownerKey,
			roomId,
			threadUid,
			source,
		);
	}

	hasUnresolvedSavedDraftRecovery(
		ownerKey: string,
		roomId: string,
		threadUid = "",
	): boolean {
		void this.anonymousRecoveryRevision;
		return this.anonymousRecoveryStore.hasContextSource(
			ownerKey,
			roomId,
			threadUid,
			"saved-draft",
		);
	}

	clearAnonymousRecoveryEntry(entryId: string): boolean {
		const cleared = this.anonymousRecoveryStore.clearEntry(entryId);
		if (cleared) {
			this.anonymousRecoveryRevision += 1;
		}
		return cleared;
	}

	clearAnonymousRecoveryContext(
		ownerKey: string,
		roomId: string,
		threadUid = "",
		options?: ClearAnonymousRecoveryOptions,
	): boolean {
		const cleared = this.anonymousRecoveryStore.clearContext(
			ownerKey,
			roomId,
			threadUid,
			options,
		);
		if (cleared) {
			this.anonymousRecoveryRevision += 1;
		}
		return cleared;
	}

	clearAnonymousRecoveryForOwner(ownerKey: string): boolean {
		const cleared = this.anonymousRecoveryStore.clearForOwner(ownerKey);
		if (cleared) {
			this.anonymousRecoveryRevision += 1;
		}
		return cleared;
	}

	clearAllAnonymousRecovery(): boolean {
		const cleared = this.anonymousRecoveryStore.clearAll();
		if (cleared) {
			this.anonymousRecoveryRevision += 1;
		}
		return cleared;
	}

	get isEffectiveFocused(): boolean {
		return this.isWindowFocused && !this.isIdleAway;
	}

	get isSplitLayout(): boolean {
		return (
			!this.isMobileLayout &&
			this.stageContentRect !== undefined &&
			this.stageContentRect.width < this.splitLayoutBreakpoint
		);
	}

	get currentInspector(): ChatInspectorRoute | null {
		return this.inspectorStack.at(-1) ?? null;
	}

	get canInspectorGoBack(): boolean {
		return this.inspectorStack.length > 1;
	}

	get activeThreadRoute(): ChatInspectorThreadRoute | null {
		const top = this.currentInspector;
		return top?.kind === "thread" ? top : null;
	}

	get activePinnedRoute(): ChatInspectorPinnedRoute | null {
		const top = this.currentInspector;
		return top?.kind === "pinned" ? top : null;
	}

	get activeThreadRootUid(): string {
		return this.activeThreadRoute?.rootUid ?? "";
	}

	get effectiveThreadDisplayMode(): ThreadDisplayMode {
		return this.threadModeOverride ?? this.threadDisplayMode;
	}

	get inspectorPlacement(): ChatInspectorPlacement {
		const route = this.currentInspector;
		if (!route) return "none";
		if (this.isMobileLayout) {
			return route.kind === "thread" ? "modal" : "center";
		}
		if (
			route.kind === "thread" &&
			this.effectiveThreadDisplayMode === "modal"
		) {
			return "modal";
		}
		const stageWidth =
			this.stageContentRect?.width ??
			(typeof window !== "undefined" ? window.innerWidth : 1280);
		if (
			stageWidth < this.splitLayoutBreakpoint ||
			(this.isTabletLayout && stageWidth < 1200)
		) {
			return "center";
		}
		return "split";
	}

	get shouldCollapseLeftForInspector(): boolean {
		if (this.inspectorPlacement !== "split") return false;
		const stageWidth =
			this.stageContentRect?.width ??
			(typeof window !== "undefined" ? window.innerWidth : 1280);
		return stageWidth < this.inspectorFourColumnBreakpoint;
	}

	get isChatPaneActive(): boolean {
		return (
			this.mobileDrawer === "none" &&
			!this.splitRoomOpen &&
			this.centerViewMode === "chat" &&
			this.inspectorPlacement !== "center"
		);
	}

	get desktopNotificationEnabled(): boolean {
		return this.desktopNotificationMode !== "off";
	}

	get drawerBackdropOpacity(): string | undefined {
		return this.isDrawerDragging &&
			(this.drawerDragTarget === "room" || this.drawerDragTarget === "music")
			? formatSwipeBackdropAlpha(this.drawerDragProgress, 0.08, 0.92)
			: undefined;
	}

	get isPushLoggingOut(): boolean {
		return this.pushLoggingOut;
	}

	set isPushLoggingOut(value: boolean) {
		this.pushLoggingOut = value;
	}

	get currentPushOperation(): Promise<void> | undefined {
		return this.pushOperation;
	}

	clearPreparedPush(): void {
		this.preparedPush = undefined;
	}

	initBaseDocumentTitle(): void {
		if (typeof document !== "undefined") {
			this.baseDocumentTitle = cleanDocumentTitle(document.title);
		}
	}

	updateMentionDocumentTitle(): void {
		if (typeof document === "undefined") return;
		const clean =
			cleanDocumentTitle(this.baseDocumentTitle || document.title) || "聊天室";
		this.baseDocumentTitle = clean;
		if (!document.title.startsWith("[提到了你]")) {
			document.title = `[提到了你] ${clean}`;
		}
	}

	restoreDocumentTitle(): void {
		if (typeof document === "undefined") return;
		const clean =
			cleanDocumentTitle(this.baseDocumentTitle || document.title) || "聊天室";
		this.baseDocumentTitle = clean;
		if (document.title !== clean) {
			document.title = clean;
		}
	}

	showNotice(
		msg: string,
		tone?: ChatNoticeTone,
		retry: (() => void) | null = null,
	): void {
		this.retryShare = retry;
		this.noticeText = msg;
		this.noticeTone =
			tone ??
			(/(失败|不可用|异常|错误|无法|未找到|没找到|超时|拒绝|拦截|未授予|无效|不能|失效|受限|风控|繁忙|冷却|没能准备好)/.test(
				msg,
			)
				? "error"
				: /(兜底|替代播放|备用线路|代理流|已自动切|已切备用)/.test(msg)
					? "warning"
					: /(?:已分享|准备分享)/.test(msg)
						? "share"
						: /(成功|已加入|已点播|已导入|已刷新|已保存|已删除|已开启|已同步|已移出)/.test(
									msg,
								)
							? "success"
							: "default");
		this.noticeVisible = true;
		if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
		this.noticeTimer = window.setTimeout(
			() => {
				this.noticeVisible = false;
			},
			retry
				? 12_000
				: this.noticeTone === "error" || this.noticeTone === "warning"
					? 4600
					: 3600,
		);
	}

	resetDrawerDrag(): void {
		this.isDrawerDragging = false;
		this.drawerDragTarget = "none";
		this.drawerDragX = 0;
		this.drawerDragProgress = 0;
	}

	openAuthModal(): void {
		this.showUserDetailModal = false;
		this.showProfileModal = false;
		this.showRoomInfoModal = false;
		this.showStatsModal = false;
		this.centerViewMode = "chat";
		if (this.inspectorPlacement === "center") {
			this.closeInspector();
		}
		this.splitRoomOpen = false;
		this.showAuthModal = true;
	}

	openThreadInspector(
		roomId: string,
		rootUid: string,
		initialRoot: ChatMessageRecord | null = null,
		jumpUid = "",
		push = false,
	): void {
		if (!rootUid) return;
		const nextRoute: ChatInspectorThreadRoute = {
			kind: "thread",
			roomId,
			rootUid,
			initialRoot,
			jumpUid,
		};
		this.centerViewMode = "chat";
		this.mobileDrawer = "none";
		this.splitRoomOpen = false;
		this.inspectorUnreadMainCount = 0;
		if (push && this.inspectorStack.length > 0) {
			const top = this.inspectorStack.at(-1);
			if (top?.kind === "thread" && top.rootUid === rootUid) {
				this.inspectorStack = [...this.inspectorStack.slice(0, -1), nextRoute];
				return;
			}
			this.inspectorStack = [...this.inspectorStack, nextRoute];
			return;
		}
		this.threadModeOverride = null;
		this.inspectorStack = [nextRoute];
	}

	openPinnedInspector(roomId: string, focusUid = "", push = false): void {
		const nextRoute: ChatInspectorPinnedRoute = {
			kind: "pinned",
			roomId,
			focusUid,
		};
		this.centerViewMode = "chat";
		this.mobileDrawer = "none";
		this.splitRoomOpen = false;
		this.inspectorUnreadMainCount = 0;
		if (push && this.inspectorStack.length > 0) {
			const top = this.inspectorStack.at(-1);
			if (top?.kind === "pinned") {
				this.inspectorStack = [...this.inspectorStack.slice(0, -1), nextRoute];
				return;
			}
			this.inspectorStack = [...this.inspectorStack, nextRoute];
			return;
		}
		this.threadModeOverride = null;
		this.inspectorStack = [nextRoute];
	}

	popInspector(): void {
		this.inspectorUnreadMainCount = 0;
		if (this.inspectorStack.length <= 1) {
			this.inspectorStack = [];
			this.threadModeOverride = null;
			return;
		}
		this.inspectorStack = this.inspectorStack.slice(0, -1);
	}

	closeInspector(): void {
		this.inspectorUnreadMainCount = 0;
		this.threadModeOverride = null;
		if (this.inspectorStack.length > 0) {
			this.inspectorStack = [];
		}
	}

	setThreadDisplayMode(nextMode: ThreadDisplayMode): void {
		this.threadDisplayMode = nextMode;
		this.threadModeOverride = null;
		this.inspectorUnreadMainCount = 0;
		if (typeof window !== "undefined") {
			try {
				localStorage.setItem(THREAD_MODE_STORAGE_KEY, nextMode);
			} catch {
				// Ignore
			}
		}
	}

	setTemporaryThreadDisplayMode(nextMode: ThreadDisplayMode): void {
		this.threadModeOverride = nextMode;
		this.inspectorUnreadMainCount = 0;
	}

	setSendKeyMode(nextMode: ChatSendKeyMode): void {
		this.sendKeyMode = nextMode;
		if (typeof window !== "undefined") {
			try {
				localStorage.setItem(SEND_KEY_MODE_STORAGE_KEY, nextMode);
			} catch {
				// Ignore
			}
		}
	}

	setMentionSoundEnabled(enabled: boolean): void {
		this.mentionSoundEnabled = enabled;
		if (typeof window !== "undefined") {
			try {
				localStorage.setItem(
					MENTION_SOUND_STORAGE_KEY,
					enabled ? "true" : "false",
				);
			} catch {
				// Ignore
			}
		}
	}

	playMentionSound(force = false): void {
		if (!force && !this.mentionSoundEnabled) return;
		if (typeof window === "undefined") return;
		const nowMs = Date.now();
		if (!force && nowMs - this.lastMentionSoundAt < 1200) return;
		this.lastMentionSoundAt = nowMs;
		try {
			const AudioCtor =
				window.AudioContext ||
				(window as unknown as { webkitAudioContext?: typeof AudioContext })
					.webkitAudioContext;
			if (!AudioCtor) return;
			if (!this.mentionAudioCtx || this.mentionAudioCtx.state === "closed") {
				this.mentionAudioCtx = new AudioCtor();
			}
			const ctx = this.mentionAudioCtx;
			if (ctx.state === "suspended") {
				void ctx.resume().catch(() => undefined);
			}
			const startAt = ctx.currentTime + 0.01;
			const playTone = (freq: number, offset: number, duration: number) => {
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				osc.type = "sine";
				osc.frequency.setValueAtTime(freq, startAt + offset);
				gain.gain.setValueAtTime(0.0001, startAt + offset);
				gain.gain.exponentialRampToValueAtTime(0.055, startAt + offset + 0.018);
				gain.gain.exponentialRampToValueAtTime(
					0.0001,
					startAt + offset + duration,
				);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(startAt + offset);
				osc.stop(startAt + offset + duration + 0.01);
			};
			playTone(659.25, 0, 0.09);
			playTone(880, 0.075, 0.13);
		} catch {
			// Ignore browser audio policy errors
		}
	}

	setInspectorSplitRatio(ratio: number, persist = true): void {
		const next = clampInspectorRatio(ratio);
		this.inspectorSplitRatio = next;
		if (persist && typeof window !== "undefined") {
			try {
				localStorage.setItem(INSPECTOR_RATIO_STORAGE_KEY, String(next));
			} catch {
				// Ignore
			}
		}
	}

	resetInspectorSplitRatio(): void {
		this.setInspectorSplitRatio(DEFAULT_INSPECTOR_SPLIT_RATIO, true);
	}

	private setSidePanelWidth(
		side: "left" | "right",
		width: number | null,
		persist = true,
	): void {
		const storageKey =
			side === "left"
				? LEFT_PANEL_WIDTH_STORAGE_KEY
				: RIGHT_PANEL_WIDTH_STORAGE_KEY;
		const minWidth =
			side === "left" ? MIN_LEFT_PANEL_WIDTH : MIN_RIGHT_PANEL_WIDTH;
		const maxWidth =
			side === "left" ? MAX_LEFT_PANEL_WIDTH : MAX_RIGHT_PANEL_WIDTH;
		const next =
			width !== null && Number.isFinite(width)
				? clampPanelWidth(width, minWidth, maxWidth)
				: null;
		if (side === "left") {
			this.leftPanelWidth = next;
		} else {
			this.rightPanelWidth = next;
		}
		if (persist && typeof window !== "undefined") {
			try {
				if (next === null) {
					localStorage.removeItem(storageKey);
				} else {
					localStorage.setItem(storageKey, String(next));
				}
			} catch {
				// Ignore
			}
		}
	}

	setLeftPanelWidth(width: number | null, persist = true): void {
		this.setSidePanelWidth("left", width, persist);
	}

	resetLeftPanelWidth(): void {
		this.setSidePanelWidth("left", null, true);
	}

	setRightPanelWidth(width: number | null, persist = true): void {
		this.setSidePanelWidth("right", width, persist);
	}

	resetRightPanelWidth(): void {
		this.setSidePanelWidth("right", null, true);
	}

	openSourceModal(message: ChatMessageRecord): void {
		this.sourceModalMessage = message;
	}

	closeSourceModal(): void {
		this.sourceModalMessage = null;
	}

	openStatsView(fromRoomInfo = false): void {
		this.statsOpenedFromRoomInfo = fromRoomInfo;
		const preferModal =
			this.isMobileLayout ||
			(this.isTabletLayout
				? !this.statsModeExplicitInSession || this.statsDisplayMode === "modal"
				: this.statsDisplayMode === "modal");
		if (preferModal) {
			this.centerViewMode = "chat";
			this.statsUnreadCount = 0;
			this.showStatsModal = true;
			return;
		}
		if (this.inspectorPlacement === "center") {
			this.closeInspector();
		}
		this.showStatsModal = false;
		if (fromRoomInfo) this.showRoomInfoModal = false;
		this.statsUnreadCount = 0;
		this.centerViewMode = "stats";
	}

	handleStatsLayoutModeChange(nextMode: StatsDisplayMode): void {
		this.statsModeExplicitInSession = true;
		this.statsDisplayMode = nextMode;
		if (!this.isTabletLayout && typeof window !== "undefined") {
			try {
				localStorage.setItem(STATS_MODE_STORAGE_KEY, nextMode);
			} catch {
				// Ignore
			}
		}
		if (nextMode === "modal") {
			this.centerViewMode = "chat";
			this.statsUnreadCount = 0;
			this.showStatsModal = true;
		} else {
			if (this.inspectorPlacement === "center") {
				this.closeInspector();
			}
			this.showStatsModal = false;
			this.statsUnreadCount = 0;
			this.centerViewMode = "stats";
		}
	}

	closeStatsView(): void {
		this.centerViewMode = "chat";
		this.statsUnreadCount = 0;
		this.showStatsModal = false;
		this.statsOpenedFromRoomInfo = false;
	}

	emitMentionEvent(name: string, userKey?: string): void {
		this.mentionSeq += 1;
		this.mentionEvent = {
			name,
			...(userKey ? { userKey } : {}),
			seq: this.mentionSeq,
		};
		this.mobileDrawer = "none";
		this.splitRoomOpen = false;
	}

	requestExternalPlaylist(
		playlistId: string,
		summary?: Partial<PlaylistSummary>,
	): void {
		this.showUserDetailModal = false;
		this.externalPlaylistSeq += 1;
		this.externalPlaylistRequest = {
			playlistId,
			seq: this.externalPlaylistSeq,
			summary,
		};
		this.mobileDrawer = "music";
		this.splitRoomOpen = false;
	}

	clearTargetMessage(): void {
		this.targetMessageUid = "";
		if (typeof window === "undefined") return;
		const normalizedPath = window.location.pathname.replace(/\/+$/, "") || "/";
		if (normalizedPath !== "/chat") return;
		replaceCommittedPageUrl((url) => {
			url.searchParams.delete("msg");
		});
	}

	private updatePushCooldown(): void {
		clearTimeout(this.pushCooldownTimer);
		const remaining = Math.max(0, this.pushTestUntil - Date.now());
		this.pushTestSeconds = Math.ceil(remaining / 1000);
		if (remaining > 0) {
			this.pushCooldownTimer = setTimeout(
				() => this.updatePushCooldown(),
				remaining % 1000 || 1000,
			);
		}
	}

	refreshPushDisplay(): void {
		const saved = readChatPushSettings();
		const permission: NotificationPermission =
			typeof Notification !== "undefined"
				? Notification.permission
				: saved &&
						saved.userKey === this.currentUser?.userKey &&
						saved.mode !== "off"
					? "granted"
					: "default";
		this.desktopNotificationPermission = permission;
		if (!this.pushSaving) {
			this.desktopNotificationMode =
				saved &&
				saved.userKey === this.currentUser?.userKey &&
				permission === "granted"
					? saved.mode
					: "off";
		}
		try {
			const userKey = this.currentUser?.userKey;
			this.pushTestUntil = userKey
				? Number(localStorage.getItem(pushTestStorageKey(userKey))) || 0
				: 0;
			this.updatePushCooldown();
			const legacyMode = localStorage.getItem(NOTIFICATION_MODE_STORAGE_KEY);
			this.pushNeedsMigration =
				!saved &&
				(legacyMode === "all" ||
					legacyMode === "mention" ||
					(!legacyMode &&
						localStorage.getItem(NOTIFICATION_STORAGE_KEY) === "true"));
		} catch {
			// Ignore
		}
	}

	preparePushSettings(
		chatServerUrl: string,
	): Promise<Awaited<ReturnType<typeof prepareChatPush>>> {
		this.pushPreparation ??= prepareChatPush(chatServerUrl)
			.then((prepared) => {
				this.preparedPush = prepared;
				return prepared;
			})
			.finally(() => {
				this.pushPreparation = undefined;
			});
		return this.pushPreparation;
	}

	syncPushForUser(chatServerUrl: string, userKey: string): void {
		this.refreshPushDisplay();
		const saved = readChatPushSettings();
		if (saved && saved.userKey !== userKey) {
			void (async () => {
				await this.pushOperation;
				const previous = readChatPushSettings();
				if (previous && previous.userKey !== this.currentUser?.userKey) {
					await disableChatPush(chatServerUrl, previous);
					this.preparedPush = undefined;
				}
				this.refreshPushDisplay();
			})().catch(() =>
				this.showNotice("旧账号的推送尚未关闭，请重试开启或关闭浏览器通知权限"),
			);
		} else if (
			!saved &&
			!this.preparedPush &&
			chatServerUrl &&
			supportsChatPush()
		) {
			void this.preparePushSettings(chatServerUrl).catch(() => {});
		}
	}

	private async savePushMode(
		server: string,
		auth: ChatAuthToken,
		userKey: string,
		mode: ChatDesktopNotificationMode,
	): Promise<void> {
		const saved = readChatPushSettings();
		const owned = saved?.userKey === userKey ? saved : null;
		const result = owned
			? await updateChatPushMode(server, userKey, mode)
			: "missing";
		if (result === "updated") return;
		if (mode === "off") {
			if (owned) {
				await disableChatPush(server, owned);
				this.preparedPush = undefined;
			}
			return;
		}
		if (saved && !owned) {
			await disableChatPush(server, saved);
			this.preparedPush = undefined;
		}
		const prepared =
			this.preparedPush ?? (await this.preparePushSettings(server));
		if (this.currentUser?.userKey !== userKey || !this.currentAuth) return;
		if (result === "missing" && owned && prepared.subscription) {
			await prepared.subscription.unsubscribe();
			prepared.subscription = null;
		}
		await enableChatPush(
			server,
			auth,
			userKey,
			getOrCreateVisitorId(),
			mode,
			prepared,
		);
	}

	async setDesktopNotificationMode(
		chatServerUrl: string,
		mode: ChatDesktopNotificationMode,
	): Promise<void> {
		const auth = this.currentAuth;
		const userKey = this.currentUser?.userKey;
		const server = chatServerUrl;
		if (
			!auth ||
			!userKey ||
			!server ||
			this.pushLoggingOut ||
			(this.pushSaving && mode === this.desktopNotificationMode)
		) {
			return;
		}
		const unavailable = mode === "off" ? null : chatPushUnavailableReason();
		if (unavailable) {
			this.showNotice(unavailable);
			return;
		}
		if (mode !== "off" && typeof Notification !== "undefined") {
			if (Notification.permission === "denied") {
				this.showNotice(
					"浏览器已拦截通知权限，请在地址栏网站权限中设为允许后重试",
				);
				return;
			}
			if (Notification.permission === "default") {
				const perm = await requestNotificationPermission();
				this.desktopNotificationPermission = perm;
				if (perm !== "granted") {
					if (perm === "denied") {
						this.showNotice(
							"浏览器已拦截通知权限，请在地址栏网站权限中设为允许后重试",
						);
					} else {
						this.showNotice("未授予通知权限，无法启用浏览器推送");
					}
					this.refreshPushDisplay();
					return;
				}
			}
		}
		this.desktopNotificationMode = mode;
		this.pendingPushMode = { server, auth, userKey, mode };
		if (this.pushSaving) return;
		this.pushSaving = true;
		const saveLatestMode = async () => {
			while (this.pendingPushMode) {
				const requested = this.pendingPushMode;
				this.pendingPushMode = undefined;
				if (this.currentUser?.userKey !== requested.userKey) continue;
				try {
					await this.savePushMode(
						requested.server,
						requested.auth,
						requested.userKey,
						requested.mode,
					);
					try {
						localStorage.removeItem(NOTIFICATION_MODE_STORAGE_KEY);
						localStorage.removeItem(NOTIFICATION_STORAGE_KEY);
					} catch {
						// Ignore
					}
				} catch (error) {
					if (
						this.pendingPushMode ||
						this.currentUser?.userKey !== requested.userKey
					) {
						continue;
					}
					const reason = error instanceof Error ? error.message : "";
					if (
						(typeof Notification !== "undefined" &&
							Notification.permission === "denied") ||
						(error instanceof Error && error.name === "NotAllowedError")
					) {
						this.showNotice("浏览器未授予通知权限，请检查地址栏网站权限");
					} else if (reason === "worker") {
						this.showNotice("浏览器推送脚本未能启动，请刷新后重试");
					} else if (reason === "push-api") {
						this.showNotice(
							isIOSDevice()
								? "iOS 需在 Safari 点击【分享】->【添加到主屏幕】打开后使用推送"
								: "当前浏览器环境未开放后台推送接口",
						);
					} else if (reason === "endpoint") {
						this.showNotice("当前浏览器的推送服务暂未适配");
					} else if (error instanceof Error && error.name === "AbortError") {
						this.showNotice(
							"无法连接到浏览器的推送服务（FCM），请检查网络后重试",
						);
					} else {
						this.showNotice("同步推送设置失败，请重试");
					}
				}
			}
		};
		this.pushOperation = saveLatestMode().finally(() => {
			this.pendingPushMode = undefined;
			this.pushOperation = undefined;
			this.pushSaving = false;
			this.refreshPushDisplay();
		});
	}

	async sendTestPush(chatServerUrl: string): Promise<void> {
		const auth = this.currentAuth;
		const userKey = this.currentUser?.userKey;
		if (
			!auth ||
			!userKey ||
			this.pushSaving ||
			this.pushTesting ||
			this.pushTestUntil > Date.now()
		) {
			return;
		}
		this.pushTesting = true;
		try {
			const { status, cooldownMs } = await testChatPush(
				chatServerUrl,
				auth,
				userKey,
			);
			const until = Date.now() + cooldownMs;
			try {
				localStorage.setItem(pushTestStorageKey(userKey), String(until));
			} catch {
				// Ignore
			}
			if (this.currentUser?.userKey !== userKey) return;
			this.pushTestUntil = until;
			this.updatePushCooldown();
			if (status === "sent") {
				this.showNotice("测试推送已发出，请查看系统通知");
			}
			if (status === "failed") {
				this.showNotice("测试推送未发出，请检查订阅状态");
			}
		} catch {
			this.showNotice("测试推送未发出，请检查订阅状态后重试");
		} finally {
			this.pushTesting = false;
		}
	}

	async toggleDesktopNotification(chatServerUrl: string): Promise<void> {
		if (!this.currentUser) {
			this.openAuthModal();
			return;
		}
		const next = { off: "mention", mention: "all", all: "off" } as const;
		await this.setDesktopNotificationMode(
			chatServerUrl,
			next[this.desktopNotificationMode],
		);
	}

	dispose(): void {
		this._isDisposed = true;
		if (this.noticeTimer !== null) {
			window.clearTimeout(this.noticeTimer);
			this.noticeTimer = null;
		}
		clearTimeout(this.pushCooldownTimer);
		this.activeThreadComposerToken = null;
		this.activeThreadComposerContext = null;
		this.unregisterAnonymousRecoveryCleanup?.();
		this.unregisterAnonymousRecoveryCleanup = null;
		this.clearAllAnonymousRecovery();
	}
}

export type InterconnectSiteList = InterconnectSite[];
