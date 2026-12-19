<script lang="ts">
import { onDestroy, type Snippet } from "svelte";
import {
	AiAssistantAdminApiError,
	cancelAiAssistantTask,
	clearAiAssistantHistory,
	convertAiAssistantAvatarToMxc,
	getAiAssistantDashboard,
	getCachedAiAssistantIdentity,
	isUploadedChatAvatarUrl,
	matchesAiAssistantSeed,
	previewAiAssistant,
	probeAiAssistantQuota,
	restoreAiAssistantSettings,
	saveAiAssistantSettings,
} from "./aiAssistantAdminClient";
import type {
	AiAssistantAdminDashboard,
	AiAssistantAdminTaskSummary,
	AiAssistantPreviewResponse,
	AiAssistantSettings,
	AiAssistantUsageMetric,
} from "./aiAssistantAdminTypes";
import ChatAvatar from "./ChatAvatar.svelte";
import ChatAvatarCropModal from "./ChatAvatarCropModal.svelte";
import ChatUserDetailSkeleton from "./ChatUserDetailSkeleton.svelte";
import { positionChatFloating } from "./chatFloating";
import { mxcToHttp } from "./chatReactions";
import {
	countChatStatusCharacters,
	fitsMatrixStatus,
	MAX_CHAT_STATUS_CHARACTERS,
} from "./chatStatus";
import {
	CHAT_STATUS_PRESETS,
	type ChatCustomBadge,
	type ChatUserRecentMessage,
	type ChatUserRequestedTrackItem,
} from "./chatTypes";
import type { ChatMusicTrack } from "./musicTypes";
import { readStoredWalineToken } from "./services/auth";
import { stripSiteSuffix } from "./services/identity";
import { formatChatReplyPreview, getChatReplyAttachmentKind } from "./stickerLoader";

type AdminTab = "persona" | "behavior" | "preview" | "runtime" | "badges";
type RuntimeSubTab = "tasks" | "actions" | "tracks" | "breakdown" | "messages";

interface Props {
	open: boolean;
	isAdmin: boolean;
	chatServerUrl: string;
	walineToken?: string;
	botId?: string;
	userKey: string;
	matrixId?: string | null;
	displayName?: string;
	avatarUrl?: string;
	isOnline?: boolean;
	isAway?: boolean;
	statusText?: string;
	customBadges?: ChatCustomBadge[];
	pendingHistory?: Snippet;
	recentMessages?: ChatUserRecentMessage[];
	totalMessageCount?: number;
	requestedTracks?: ChatUserRequestedTrackItem[];
	totalSongRequests?: number;
	canMention?: boolean;
	interconnectRoomName?: string;
	onEnqueueTrack?: (track: ChatMusicTrack, anchor?: HTMLElement) => void;
	onMention?: (name: string) => void;
	onJumpToMessage?: (msgUid: string) => void;
	onPreviewAvatar?: (
		src: string | undefined,
		name: string,
		triggerEl: HTMLElement | null,
	) => void;
	badgeManager?: Snippet;
	siteOrigin?: Snippet;
}

let {
	open,
	isAdmin,
	chatServerUrl,
	walineToken = "",
	botId = "",
	userKey,
	matrixId = null,
	displayName = "",
	avatarUrl = "",
	isOnline = false,
	isAway = false,
	statusText = "",
	customBadges = [],
	pendingHistory,
	recentMessages = [],
	totalMessageCount = 0,
	requestedTracks = [],
	totalSongRequests = 0,
	canMention = false,
	interconnectRoomName = "互联聊天室",
	onEnqueueTrack,
	onMention,
	onJumpToMessage,
	onPreviewAvatar,
	badgeManager,
	siteOrigin,
}: Props = $props();

let identityVerified = $state(false);
let matchedBotId = $state("");
let dashboard = $state<AiAssistantAdminDashboard | null>(null);
let dashboardLoading = $state(false);
const dashboardPending = $derived(dashboardLoading && !dashboard);
let dashboardError = $state("");
let actionError = $state("");
let actionNotice = $state("");
let conflict = $state(false);
let busyAction = $state<
	"save" | "restore" | "reload" | "quota" | "clear" | null
>(null);
let clearHistoryConfirm = $state<"cache_only" | "tasks_and_cache" | null>(null);
let settingsDraft = $state<AiAssistantSettings | null>(null);
let aliasesText = $state("");
let allowedUsersText = $state("");
let roomIdsText = $state("");
let savedSettingsJson = $state("");
let restoreConfirm = $state(false);
let previewText = $state("");
let previewResult = $state<AiAssistantPreviewResponse | null>(null);
let previewError = $state("");
let previewBusy = $state(false);
let previewDraftJson = $state("");
let previewTextSnapshot = $state("");
let taskNotice = $state("");
let cancellingTasks = $state<Record<string, boolean>>({});
let avatarPickerOpen = $state(false);
let avatarPickerScope = $state<{ version: number; targetBotId: string } | null>(
	null,
);
let avatarUploadBusy = $state(false);
let avatarUploadError = $state("");
let avatarUploadNotice = $state("");
let activeTab = $state<AdminTab>("persona");
let runtimeSubTab = $state<RuntimeSubTab>("tasks");

const runtimeHasTasks = $derived((dashboard?.tasks.length ?? 0) > 0);
const runtimeHasActions = $derived((dashboard?.actionLogs?.length ?? 0) > 0);
const runtimeHasTracks = $derived(
	totalSongRequests > 0 || requestedTracks.length > 0,
);
const runtimeHasBreakdown = $derived(
	Boolean(
		dashboard?.runtime.quota.breakdown &&
			dashboard.runtime.quota.breakdown.length > 0,
	),
);
const runtimeHasMessages = $derived(
	totalMessageCount > 0 || recentMessages.length > 0,
);
const runtimeHasAnyTab = $derived(
	runtimeHasTasks ||
		runtimeHasActions ||
		runtimeHasTracks ||
		runtimeHasBreakdown ||
		runtimeHasMessages,
);
const runtimeTasksDisabled = $derived(
	Boolean(dashboard) && !runtimeHasTasks && runtimeHasAnyTab,
);
const runtimeActionsDisabled = $derived(
	Boolean(dashboard) && !runtimeHasActions,
);
const runtimeTracksDisabled = $derived(!pendingHistory && !runtimeHasTracks);
const runtimeBreakdownDisabled = $derived(
	Boolean(dashboard) && !runtimeHasBreakdown,
);
const runtimeMessagesDisabled = $derived(
	!pendingHistory && !runtimeHasMessages,
);

function getRuntimeSubTabClass(active: boolean, disabled: boolean): string {
	if (active) {
		return "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border-none cursor-pointer transition-colors bg-(--primary) text-white";
	}
	if (disabled) {
		return "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border-none cursor-not-allowed transition-colors bg-transparent text-[var(--skin-text-mute)] opacity-45";
	}
	return "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border-none cursor-pointer transition-colors bg-transparent text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]";
}

$effect(() => {
	const disabledMap: Record<RuntimeSubTab, boolean> = {
		tasks: runtimeTasksDisabled,
		actions: runtimeActionsDisabled,
		tracks: runtimeTracksDisabled,
		breakdown: runtimeBreakdownDisabled,
		messages: runtimeMessagesDisabled,
	};
	if (!disabledMap[runtimeSubTab]) return;
	const order: RuntimeSubTab[] = [
		"tasks",
		"actions",
		"tracks",
		"breakdown",
		"messages",
	];
	const fallback = order.find((tab) => !disabledMap[tab]);
	if (fallback) runtimeSubTab = fallback;
});
let statusDropdownOpen = $state(false);
let statusTriggerEl = $state<HTMLButtonElement | null>(null);
let statusMenuEl = $state<HTMLDivElement | null>(null);
let customStatusInput = $state("");
let composingStatus = $state(false);
const aiStatusInputId = $props.id();
const trimmedAiStatus = $derived(customStatusInput.trim());
const aiStatusLength = $derived(countChatStatusCharacters(trimmedAiStatus));
const aiStatusFitsMatrix = $derived(fitsMatrixStatus(trimmedAiStatus));
const canApplyAiStatus = $derived(
	aiStatusLength > 0 &&
		aiStatusLength <= MAX_CHAT_STATUS_CHARACTERS &&
		aiStatusFitsMatrix &&
		!composingStatus,
);
let botIdCopied = $state(false);
let copyBotIdTimer: number | null = null;
let scopeVersion = 0;
let scopeController: AbortController | null = null;

onDestroy(() => {
	if (copyBotIdTimer !== null) {
		window.clearTimeout(copyBotIdTimer);
		copyBotIdTimer = null;
	}
});

const draftIsDirty = $derived(
	Boolean(
		settingsDraft &&
			savedSettingsJson &&
			JSON.stringify(buildSettingsFromDraft()) !== savedSettingsJson,
	),
);
const previewOutdated = $derived(
	Boolean(
		previewResult &&
			settingsDraft &&
			(JSON.stringify(buildSettingsFromDraft()) !== previewDraftJson ||
				previewText.trim() !== previewTextSnapshot),
	),
);
const previewAvatarUrl = $derived.by(() =>
	mxcToHttp(settingsDraft?.profile.avatarUrl ?? "", chatServerUrl),
);
const resolvedAvatarUrl = $derived(previewAvatarUrl || avatarUrl || "");
const resolvedBotName = $derived.by(() => {
	const raw = settingsDraft?.profile.nickname.trim() || displayName.trim();
	return stripSiteSuffix(raw) || raw || matchedBotId || "AI 助手";
});
const avatarUploadAuth = $derived.by(() => ({
	kind: "waline" as const,
	token: walineToken.trim() || readStoredWalineToken(),
}));

function parseLines(value: string): string[] {
	return [
		...new Set(
			value
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter(Boolean),
		),
	];
}

function buildSettingsFromDraft(): AiAssistantSettings {
	const draft = settingsDraft;
	if (!draft) throw new Error("AI settings are not loaded");
	return {
		profile: {
			...draft.profile,
			nickname:
				stripSiteSuffix(draft.profile.nickname.trim()) ||
				draft.profile.nickname.trim(),
			avatarUrl: draft.profile.avatarUrl.trim(),
			status: (draft.profile.status ?? "").trim(),
		},
		aliases: parseLines(aliasesText),
		persona: {
			...draft.persona,
			extraSystemInstructions: draft.persona.extraSystemInstructions ?? "",
		},
		behavior: {
			...draft.behavior,
			siteChatEnabled: draft.behavior.siteChatEnabled !== false,
			dmEnabled: draft.behavior.dmEnabled !== false,
			commentAutoReplyEnabled: draft.behavior.commentAutoReplyEnabled === true,
			streamingEnabled: draft.behavior.streamingEnabled !== false,
			historySearchEnabled: draft.behavior.historySearchEnabled !== false,
			musicEnabled: draft.behavior.musicEnabled !== false,
			triggerMode: draft.behavior.triggerMode ?? "mention_only",
			proactiveCooldownSeconds: draft.behavior.proactiveCooldownSeconds ?? 300,
			dailyWarningThresholdPercent:
				draft.behavior.dailyWarningThresholdPercent ?? 85,
			minuteWarningThresholdPercent:
				draft.behavior.minuteWarningThresholdPercent ?? 80,
			allowedUsers: parseLines(allowedUsersText),
			roomIds: parseLines(roomIdsText),
		},
	};
}

function setDraftFromDashboard(next: AiAssistantAdminDashboard) {
	avatarUploadNotice = "";
	avatarUploadError = "";
	const settings = structuredClone(next.configuration.settings);
	settings.profile.nickname =
		stripSiteSuffix(settings.profile.nickname) || settings.profile.nickname;
	settings.profile.status = (settings.profile.status ?? "").trim();
	settings.persona.extraSystemInstructions =
		settings.persona.extraSystemInstructions ?? "";
	settings.behavior.siteChatEnabled =
		settings.behavior.siteChatEnabled !== false;
	settings.behavior.dmEnabled = settings.behavior.dmEnabled !== false;
	settings.behavior.commentAutoReplyEnabled =
		settings.behavior.commentAutoReplyEnabled === true;
	settings.behavior.streamingEnabled =
		settings.behavior.streamingEnabled !== false;
	settings.behavior.historySearchEnabled =
		settings.behavior.historySearchEnabled !== false;
	settings.behavior.musicEnabled = settings.behavior.musicEnabled !== false;
	settings.behavior.triggerMode =
		settings.behavior.triggerMode ?? "mention_only";
	settings.behavior.proactiveCooldownSeconds =
		settings.behavior.proactiveCooldownSeconds ?? 300;
	settings.behavior.dailyWarningThresholdPercent =
		settings.behavior.dailyWarningThresholdPercent ?? 85;
	settings.behavior.minuteWarningThresholdPercent =
		settings.behavior.minuteWarningThresholdPercent ?? 80;
	settingsDraft = settings;
	aliasesText = settings.aliases.join("\n");
	allowedUsersText = settings.behavior.allowedUsers.join("\n");
	roomIdsText = settings.behavior.roomIds.join("\n");
	savedSettingsJson = JSON.stringify(settings);
}

function resetPanelState() {
	identityVerified = false;
	matchedBotId = "";
	dashboard = null;
	dashboardLoading = false;
	dashboardError = "";
	actionError = "";
	actionNotice = "";
	conflict = false;
	busyAction = null;
	clearHistoryConfirm = null;
	settingsDraft = null;
	aliasesText = "";
	allowedUsersText = "";
	roomIdsText = "";
	savedSettingsJson = "";
	restoreConfirm = false;
	previewText = "";
	previewResult = null;
	previewError = "";
	previewBusy = false;
	previewDraftJson = "";
	previewTextSnapshot = "";
	taskNotice = "";
	cancellingTasks = {};
	avatarPickerOpen = false;
	avatarPickerScope = null;
	avatarUploadBusy = false;
	avatarUploadError = "";
	avatarUploadNotice = "";
	activeTab = "persona";
	runtimeSubTab = "tasks";
	statusDropdownOpen = false;
	customStatusInput = "";
	composingStatus = false;
	botIdCopied = false;
}

$effect(() => {
	if (!open || !statusDropdownOpen) return;

	const handlePointerDown = (event: PointerEvent) => {
		const target = event.target;
		if (!(target instanceof Node)) return;
		if (statusMenuEl?.contains(target) || statusTriggerEl?.contains(target)) {
			return;
		}
		statusDropdownOpen = false;
	};

	const handleKeydown = (event: KeyboardEvent) => {
		if (event.isComposing || event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		statusDropdownOpen = false;
		statusTriggerEl?.focus({ preventScroll: true });
	};

	document.addEventListener("pointerdown", handlePointerDown, {
		capture: true,
	});
	document.addEventListener("keydown", handleKeydown, { capture: true });
	return () => {
		document.removeEventListener("pointerdown", handlePointerDown, {
			capture: true,
		});
		document.removeEventListener("keydown", handleKeydown, { capture: true });
	};
});

function toggleAiStatusDropdown() {
	if (!settingsDraft || busyAction !== null) return;
	if (!statusDropdownOpen) {
		customStatusInput = (settingsDraft.profile.status ?? "").trim();
		composingStatus = false;
	}
	statusDropdownOpen = !statusDropdownOpen;
}

function selectAiStatus(nextStatus: string) {
	if (!settingsDraft) return;
	const clean = nextStatus.trim();
	settingsDraft.profile.status =
		(settingsDraft.profile.status ?? "").trim() === clean && clean !== ""
			? ""
			: clean;
	statusDropdownOpen = false;
}

function applyCustomAiStatus(event: SubmitEvent) {
	event.preventDefault();
	if (!settingsDraft || !canApplyAiStatus) return;
	settingsDraft.profile.status = trimmedAiStatus;
	statusDropdownOpen = false;
}

$effect.pre(() => {
	const targetUserKey = userKey;
	const targetMatrixId = matrixId;
	const presetBotId = botId.trim();
	const hasMatrixIdentifier =
		targetUserKey.trim().startsWith("matrix:") ||
		targetUserKey.trim().startsWith("@") ||
		Boolean(targetMatrixId?.trim()) ||
		Boolean(presetBotId);
	const active = open && isAdmin && hasMatrixIdentifier;
	const serverUrl = chatServerUrl;
	const token = walineToken.trim() || readStoredWalineToken();
	const version = ++scopeVersion;
	const controller = new AbortController();
	scopeController = controller;
	resetPanelState();

	if (!active) {
		return () => {
			controller.abort();
			if (scopeVersion === version) scopeVersion += 1;
		};
	}

	void (async () => {
		try {
			let resolvedBotId = presetBotId;
			if (!resolvedBotId) {
				const identity = await getCachedAiAssistantIdentity(
					serverUrl,
					token,
					controller.signal,
				);
				if (scopeVersion !== version || controller.signal.aborted) return;
				if (
					!identity.available ||
					!identity.botId ||
					!matchesAiAssistantSeed(identity.botId, targetUserKey, targetMatrixId)
				) {
					return;
				}
				resolvedBotId = identity.botId;
			}

			identityVerified = true;
			matchedBotId = resolvedBotId;
			dashboardLoading = true;
			try {
				const next = await getAiAssistantDashboard(
					serverUrl,
					token,
					resolvedBotId,
					controller.signal,
				);
				if (scopeVersion !== version || controller.signal.aborted) return;
				if (next.botId !== resolvedBotId) {
					throw new Error("管理服务返回的账号与当前资料不一致。");
				}
				dashboard = next;
				setDraftFromDashboard(next);
			} catch (error) {
				if (scopeVersion !== version || controller.signal.aborted) return;
				dashboardError = getErrorMessage(error);
			} finally {
				if (scopeVersion === version && !controller.signal.aborted) {
					dashboardLoading = false;
				}
			}
		} catch {
			// 身份无法精确确认时保持静默。
		}
	})();

	return () => {
		controller.abort();
		if (scopeVersion === version) scopeVersion += 1;
	};
});

function getErrorMessage(error: unknown): string {
	if (error instanceof AiAssistantAdminApiError) return error.message;
	if (error instanceof TypeError) {
		return "无法连接到管理服务，请检查网络后重试。";
	}
	if (error instanceof Error && error.message) return error.message;
	return "请求失败，请检查网络后重试。";
}

function getActiveSignal(): AbortSignal | null {
	if (!scopeController || scopeController.signal.aborted) return null;
	return scopeController.signal;
}

function validateSettings(settings: AiAssistantSettings): string {
	const nickname = settings.profile.nickname.trim();
	if (!nickname) return "昵称不能为空。";
	if (nickname.length > 80) return "昵称最多 80 个字符。";
	if (settings.profile.bio.length > 1000) return "简介最多 1000 个字符。";
	if (settings.aliases.length > 10) return "别名最多 10 个，请删除多余项目。";
	if (settings.aliases.some((alias) => !alias.trim())) return "别名不能留空。";
	if (settings.persona.instructions.length > 6000) {
		return "人设说明最多 6000 个字符。";
	}
	if ((settings.persona.extraSystemInstructions ?? "").length > 2000) {
		return "附加系统指令最多 2000 个字符。";
	}
	const behavior = settings.behavior;
	if (
		behavior.proactiveCooldownSeconds !== undefined &&
		(!Number.isInteger(behavior.proactiveCooldownSeconds) ||
			behavior.proactiveCooldownSeconds < 60 ||
			behavior.proactiveCooldownSeconds > 3600)
	) {
		return "主动插话冷却应在 60 到 3600 秒之间。";
	}
	if (
		(behavior.dailyWarningThresholdPercent !== undefined &&
			(!Number.isInteger(behavior.dailyWarningThresholdPercent) ||
				behavior.dailyWarningThresholdPercent < 50 ||
				behavior.dailyWarningThresholdPercent > 99)) ||
		(behavior.minuteWarningThresholdPercent !== undefined &&
			(!Number.isInteger(behavior.minuteWarningThresholdPercent) ||
				behavior.minuteWarningThresholdPercent < 50 ||
				behavior.minuteWarningThresholdPercent > 99))
	) {
		return "预警阈值应在 50% 到 99% 之间。";
	}
	if (behavior.historyTurns < 0 || behavior.historyTurns > 10) {
		return "上下文轮数应在 0 到 10 之间。";
	}
	if (behavior.historyCharacters < 0 || behavior.historyCharacters > 4000) {
		return "上下文字符数应在 0 到 4000 之间。";
	}
	if (behavior.maxOutputTokens < 64 || behavior.maxOutputTokens > 1024) {
		return "最大输出长度应在 64 到 1024 之间。";
	}
	if (
		behavior.defaultHistoryMessages < 1 ||
		behavior.defaultHistoryMessages > 100 ||
		behavior.maxHistoryMessages < 1 ||
		behavior.maxHistoryMessages > 100
	) {
		return "默认和最大历史消息数应在 1 到 100 之间。";
	}
	if (behavior.defaultHistoryMessages > behavior.maxHistoryMessages) {
		return "默认历史消息数不能大于最大历史消息数。";
	}
	const integerValues = [
		behavior.historyTurns,
		behavior.historyCharacters,
		behavior.maxOutputTokens,
		behavior.defaultHistoryMessages,
		behavior.maxHistoryMessages,
	];
	if (integerValues.some((value) => !Number.isInteger(value))) {
		return "上下文与历史消息数量必须填写整数。";
	}
	if (
		settings.profile.avatarUrl &&
		!/^mxc:\/\/[^/\s]+\/[^/\s]+$/.test(settings.profile.avatarUrl)
	) {
		return "头像地址须为空或使用 mxc://服务器/媒体标识。";
	}
	return "";
}

function startFreshScopeAction(): {
	version: number;
	targetBotId: string;
	signal: AbortSignal;
} | null {
	const signal = getActiveSignal();
	if (!identityVerified || !matchedBotId || !signal) return null;
	return {
		version: scopeVersion,
		targetBotId: matchedBotId,
		signal,
	};
}

function isCurrentAction(scope: {
	version: number;
	targetBotId: string;
}): boolean {
	return (
		scopeVersion === scope.version &&
		matchedBotId === scope.targetBotId &&
		Boolean(scopeController && !scopeController.signal.aborted)
	);
}

function openAvatarPicker() {
	const scope = startFreshScopeAction();
	if (!scope || avatarUploadBusy || busyAction !== null) return;
	avatarPickerScope = {
		version: scope.version,
		targetBotId: scope.targetBotId,
	};
	avatarUploadError = "";
	avatarUploadNotice = "";
	avatarPickerOpen = true;
}

async function handleAvatarUploaded(nextAvatarUrl: string) {
	avatarPickerOpen = false;
	const pendingScope = avatarPickerScope;
	if (!pendingScope || !settingsDraft) return;
	const scope = {
		version: pendingScope.version,
		targetBotId: pendingScope.targetBotId,
	};
	const signal = getActiveSignal();
	if (!isCurrentAction(scope) || !signal) return;
	if (!isUploadedChatAvatarUrl(nextAvatarUrl, chatServerUrl)) {
		avatarUploadError = "请从本地选择图片并上传；不支持外部图片链接。";
		avatarPickerScope = null;
		return;
	}

	avatarUploadBusy = true;
	avatarUploadError = "";
	avatarUploadNotice = "正在转换 Matrix 头像…";
	try {
		const mxcUrl = await convertAiAssistantAvatarToMxc(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			nextAvatarUrl,
			signal,
		);
		if (!isCurrentAction(scope)) return;
		settingsDraft.profile.avatarUrl = mxcUrl;
		avatarUploadNotice = "头像已更新到草稿，保存后同步。";
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		avatarUploadError = getErrorMessage(error);
		avatarUploadNotice = "";
	} finally {
		if (isCurrentAction(scope)) {
			avatarUploadBusy = false;
			avatarPickerScope = null;
		}
	}
}

function clearAvatarDraft() {
	if (!settingsDraft || avatarUploadBusy || busyAction !== null) return;
	settingsDraft.profile.avatarUrl = "";
	avatarUploadError = "";
	avatarUploadNotice = "头像已从草稿清除，保存后同步。";
}

async function refreshDashboard(
	options: { quiet?: boolean; afterAction?: boolean } = {},
): Promise<void> {
	const scope = startFreshScopeAction();
	if (!scope) return;
	const token = walineToken.trim() || readStoredWalineToken();
	if (!options.quiet) busyAction = "reload";
	if (!options.afterAction) actionError = "";
	dashboardError = "";
	if (!options.quiet) actionNotice = "";
	dashboardLoading = true;
	try {
		const next = await getAiAssistantDashboard(
			chatServerUrl,
			token,
			scope.targetBotId,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		if (next.botId !== scope.targetBotId) {
			throw new Error("管理服务返回的账号与当前资料不一致。");
		}
		dashboard = next;
		if (!options.quiet || !draftIsDirty) setDraftFromDashboard(next);
		if (!options.quiet) conflict = false;
		if (!options.quiet) actionNotice = "已加载最新配置。";
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		const message = getErrorMessage(error);
		if (!dashboard) dashboardError = message;
		else actionError = message;
	} finally {
		if (isCurrentAction(scope)) {
			dashboardLoading = false;
			if (!options.quiet) busyAction = null;
		}
	}
}

async function saveSettings() {
	if (!dashboard || avatarUploadBusy) return;
	const scope = startFreshScopeAction();
	if (!scope) return;
	let settings: AiAssistantSettings;
	try {
		settings = buildSettingsFromDraft();
	} catch {
		actionError = "配置尚未加载。";
		return;
	}
	const validation = validateSettings(settings);
	if (validation) {
		actionError = validation;
		actionNotice = "";
		return;
	}

	busyAction = "save";
	actionError = "";
	actionNotice = "";
	conflict = false;
	restoreConfirm = false;
	try {
		const next = await saveAiAssistantSettings(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			dashboard.configuration.revision,
			settings,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		if (next.botId !== scope.targetBotId) {
			throw new Error("管理服务返回的账号与当前资料不一致。");
		}
		dashboard = next;
		setDraftFromDashboard(next);
		actionNotice = "设置已保存。";
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		actionError = getErrorMessage(error);
		conflict =
			error instanceof AiAssistantAdminApiError && error.status === 409;
	} finally {
		if (isCurrentAction(scope)) busyAction = null;
	}
}

async function restoreSettings() {
	if (!dashboard || avatarUploadBusy) return;
	if (!restoreConfirm) {
		restoreConfirm = true;
		return;
	}
	const scope = startFreshScopeAction();
	if (!scope) return;

	busyAction = "restore";
	restoreConfirm = false;
	actionError = "";
	actionNotice = "";
	conflict = false;
	try {
		const next = await restoreAiAssistantSettings(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			dashboard.configuration.revision,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		if (next.botId !== scope.targetBotId) {
			throw new Error("管理服务返回的账号与当前资料不一致。");
		}
		dashboard = next;
		setDraftFromDashboard(next);
		actionNotice = "已恢复上一版配置。";
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		actionError = getErrorMessage(error);
		conflict =
			error instanceof AiAssistantAdminApiError && error.status === 409;
	} finally {
		if (isCurrentAction(scope)) busyAction = null;
	}
}

async function runPreview() {
	if (!previewText.trim() || previewBusy) return;
	const scope = startFreshScopeAction();
	if (!scope) return;
	let settings: AiAssistantSettings;
	try {
		settings = buildSettingsFromDraft();
	} catch {
		previewError = "配置尚未加载。";
		return;
	}
	const validation = validateSettings(settings);
	if (validation) {
		previewError = validation;
		return;
	}

	previewBusy = true;
	previewError = "";
	previewResult = null;
	previewDraftJson = JSON.stringify(settings);
	previewTextSnapshot = previewText.trim();
	try {
		const result = await previewAiAssistant(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			previewTextSnapshot,
			settings,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		previewResult = result;
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		previewError = getErrorMessage(error);
	} finally {
		if (isCurrentAction(scope)) previewBusy = false;
	}
}

async function cancelTask(task: AiAssistantAdminTaskSummary) {
	if (task.status !== "queued" && task.status !== "running") return;
	const scope = startFreshScopeAction();
	if (!scope) return;
	cancellingTasks = { ...cancellingTasks, [task.id]: true };
	actionError = "";
	taskNotice = "";
	try {
		await cancelAiAssistantTask(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			task.id,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		taskNotice = "已取消任务。";
		await refreshDashboard({ quiet: true, afterAction: true });
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		actionError = getErrorMessage(error);
	} finally {
		if (isCurrentAction(scope)) {
			const next = { ...cancellingTasks };
			delete next[task.id];
			cancellingTasks = next;
		}
	}
}

async function runQuotaProbe() {
	if (!dashboard || busyAction !== null) return;
	const scope = startFreshScopeAction();
	if (!scope) return;
	busyAction = "quota";
	actionError = "";
	actionNotice = "";
	try {
		const res = await probeAiAssistantQuota(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		dashboard = res.dashboard;
		if (!draftIsDirty) setDraftFromDashboard(res.dashboard);
		actionNotice = `实时额度已更新（探活耗时 ${formatElapsed(res.elapsedMs)}）。`;
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		actionError = getErrorMessage(error);
	} finally {
		if (isCurrentAction(scope)) busyAction = null;
	}
}

async function runClearHistory(scopeMode: "cache_only" | "tasks_and_cache") {
	if (!dashboard || busyAction !== null) return;
	if (clearHistoryConfirm !== scopeMode) {
		clearHistoryConfirm = scopeMode;
		return;
	}
	const scope = startFreshScopeAction();
	if (!scope) return;
	busyAction = "clear";
	clearHistoryConfirm = null;
	actionError = "";
	actionNotice = "";
	try {
		const res = await clearAiAssistantHistory(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			scopeMode,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		dashboard = res.dashboard;
		actionNotice =
			scopeMode === "tasks_and_cache"
				? `已清空 ${res.clearedTasks} 条历史任务与材料缓存（设置与额度统计已保留）。`
				: "已清空材料与分段摘要缓存。";
	} catch (error) {
		if (!isCurrentAction(scope)) return;
		actionError = getErrorMessage(error);
	} finally {
		if (isCurrentAction(scope)) busyAction = null;
	}
}

async function copyBotId() {
	if (!matchedBotId || typeof navigator === "undefined" || !navigator.clipboard)
		return;
	try {
		await navigator.clipboard.writeText(matchedBotId);
		botIdCopied = true;
		if (copyBotIdTimer !== null) window.clearTimeout(copyBotIdTimer);
		copyBotIdTimer = window.setTimeout(() => {
			botIdCopied = false;
			copyBotIdTimer = null;
		}, 1800);
	} catch {
		// Ignore clipboard permission errors
	}
}

function formatLocalTime(value: string | null | undefined): string {
	if (!value) return "未知";
	const date = new Date(value);
	if (!Number.isFinite(date.getTime())) return "时间无效";
	const now = new Date();
	const hh = String(date.getHours()).padStart(2, "0");
	const mm = String(date.getMinutes()).padStart(2, "0");
	if (date.toDateString() === now.toDateString()) {
		return `今天 ${hh}:${mm}`;
	}
	return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${hh}:${mm}`;
}

function formatMessageTime(ts: number): string {
	if (!ts) return "";
	const d = new Date(ts);
	const now = new Date();
	const hh = String(d.getHours()).padStart(2, "0");
	const min = String(d.getMinutes()).padStart(2, "0");
	if (d.toDateString() === now.toDateString()) return `今天 ${hh}:${min}`;
	return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${hh}:${min}`;
}

function formatMessageSummary(msg: ChatUserRecentMessage): string {
	return formatChatReplyPreview(
		msg.content || "",
		undefined,
		getChatReplyAttachmentKind(msg),
		false,
		msg.attachmentLabel,
	);
}

function formatCount(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) {
		return "未知";
	}
	return new Intl.NumberFormat("zh-CN").format(value);
}

function formatCompactCount(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) {
		return "—";
	}
	if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`;
	return new Intl.NumberFormat("zh-CN").format(value);
}

function computeMetricPercent(metric: AiAssistantUsageMetric): number {
	if (typeof metric.percent === "number" && Number.isFinite(metric.percent)) {
		return Math.min(100, Math.max(0, metric.percent));
	}
	if (
		typeof metric.used === "number" &&
		typeof metric.limit === "number" &&
		metric.limit > 0
	) {
		return Math.min(
			100,
			Math.max(0, Math.round((metric.used / metric.limit) * 100)),
		);
	}
	return 0;
}

function formatMetricCompact(metric: AiAssistantUsageMetric): string {
	const used = formatCompactCount(metric.used);
	if (metric.limit === null || metric.limit === undefined) {
		return used;
	}
	return `${used} / ${formatCompactCount(metric.limit)}`;
}

function formatTaskStatus(
	status: AiAssistantAdminTaskSummary["status"],
): string {
	const labels: Record<AiAssistantAdminTaskSummary["status"], string> = {
		queued: "排队中",
		running: "运行中",
		succeeded: "已完成",
		failed: "失败",
		cancelled: "已取消",
	};
	return labels[status];
}

function taskStatusBadgeClass(
	status: AiAssistantAdminTaskSummary["status"],
): string {
	if (status === "running") {
		return "bg-sky-500/12 text-sky-600 dark:text-sky-400";
	}
	if (status === "queued") {
		return "bg-amber-500/12 text-amber-600 dark:text-amber-400";
	}
	if (status === "succeeded") {
		return "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400";
	}
	if (status === "failed") {
		return "bg-red-500/12 text-red-600 dark:text-red-400";
	}
	return "bg-black/8 dark:bg-white/10 text-[var(--chat-meta-color)]";
}

function formatElapsed(value: number): string {
	if (!Number.isFinite(value) || value < 0) return "未知";
	if (value < 1000) return `${value} ms`;
	return `${(value / 1000).toFixed(1)} s`;
}

function formatPhase(value: string): string {
	const labels: Record<string, string> = {
		checking_access: "校验权限",
		reading_materials: "读取材料",
		preparing_prompt: "整理上下文",
		calling_model: "等待模型回答",
		generating_stream: "流式生成中",
		summarizing_chunks: "分段整理",
		waiting_for_provider: "等待限流恢复",
		queued: "排队中",
	};
	return labels[value] ?? "处理中";
}

function formatTaskError(value: string): string {
	const labels: Record<string, string> = {
		provider_input_limit: "本次输入超过模型上限",
		provider_rate_limit: "模型服务短时限流",
		provider_daily_limit: "供应商每日额度已满",
		provider_limit: "模型服务限制了本次请求",
		forbidden: "访问权限已变化",
		timeout: "模型响应超时",
		output_limit: "回答达到输出上限",
		context_limit: "本次材料超过处理预算",
		materials_unavailable: "没有取得可读材料",
		summary_disabled: "聊天总结已关闭",
		feature_disabled: "所需功能已关闭",
		paused: "已暂停新任务",
		interrupted: "服务重启中断任务",
		invalid_request: "请求不符合当前设置",
		model_failed: "模型调用失败",
	};
	return labels[value] ?? "任务未完成，请稍后重试";
}

function formatActionToolName(tool: string): string {
	const labels: Record<string, string> = {
		request_music: "点歌入队 / 立即播",
		skip_music: "切歌",
		search_music: "搜索曲库",
		get_music_status: "查点歌台状态",
		music_guard: "防假点歌拦截",
		search_chat: "检索聊天记录",
		search_articles: "检索公开文章",
		lookup_member: "查成员资料",
	};
	return labels[tool] ?? tool;
}

function taskCanCancel(task: AiAssistantAdminTaskSummary): boolean {
	return task.status === "queued" || task.status === "running";
}

function formatOperationName(operation: string): string {
	const labels: Record<string, string> = {
		chat: "闲聊问答",
		summarize_chat: "聊天总结",
		summarize_article: "文章总结",
		summarize_latest_article: "最新文章总结",
		preview: "试聊预览",
		smoke: "连通测试",
		quota_probe: "额度检测",
	};
	return labels[operation] || operation || "未知操作";
}

function formatBreakdownOperation(source: string, operation: string): string {
	const opLabel = formatOperationName(operation);
	return source === "preview" &&
		operation !== "preview" &&
		operation !== "smoke"
		? `${opLabel}（测试）`
		: opLabel;
}

function formatTaskSource(
	source: AiAssistantAdminTaskSummary["source"],
): string {
	if (source === "matrix") return "Matrix 互联";
	if (source === "site_chat") return "站内闲聊";
	if (source === "comment") return "评论区";
	return "";
}

const fieldClass =
	"chat-ai-field-input w-full min-w-0 rounded-lg border border-black/10 bg-(--card-bg) px-3 py-2 text-[13px] text-[var(--deep-text)] placeholder:text-[var(--chat-meta-color)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/50 disabled:opacity-60 dark:border-white/10";
const actionButtonClass =
	"chat-send-btn chat-member-card-primary-btn min-h-8 rounded-lg! px-3.5! py-1.5! text-xs! font-medium transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/60 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
	"chat-btn-ghost min-h-8 rounded-lg border border-black/10 bg-black/3 px-3 py-1.5 text-xs font-medium text-[var(--deep-text)] transition-colors hover:bg-black/6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10 cursor-pointer";
</script>

{#if isAdmin && identityVerified && matchedBotId}
	<div
		class="chat-ai-admin-panel flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(16rem,34%)_minmax(0,66%)] lg:grid-cols-[minmax(19rem,34%)_minmax(0,66%)] md:grid-rows-[minmax(0,1fr)] overflow-y-auto md:overflow-hidden custom-scrollbar"
		aria-label="AI 助手名片与站长工作台"
	>
		<!-- 左栏：身份状态卡 + 今日额度 + 固定底部 @ 快捷操作 -->
		<aside class="w-full md:min-h-0 border-b md:border-b-0 md:border-r border-(--chat-divider-color) flex flex-col">
			<div class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar chat-scrollbar-stable p-4 pb-3 space-y-3">
			<!-- 1. 身份与运行状态卡 -->
			<div class="rounded-xl bg-(--btn-regular-bg) p-3.5 border border-black/5 dark:border-white/10 space-y-3">
				<div class="flex items-start gap-3">
					<div class="relative shrink-0">
						<button
							type="button"
							class="chat-avatar-zoom-btn block"
							aria-label={`查看大图查看 ${resolvedBotName} 的头像`}
							onclick={(e) => onPreviewAvatar?.(resolvedAvatarUrl, resolvedBotName, e.currentTarget)}
						>
							<ChatAvatar
								src={resolvedAvatarUrl}
								name={resolvedBotName}
								alt="AI 助手头像"
								size="lg"
								ring
							/>
						</button>
						{#if settingsDraft}
							<button
								type="button"
								class="chat-profile-avatar-badge cursor-pointer"
								aria-label="更换 AI 头像"
								disabled={busyAction !== null || avatarUploadBusy}
								onclick={openAvatarPicker}
							>
								<svg class="size-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
									<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
									<path d="m15 5 4 4" />
								</svg>
							</button>
						{/if}
					</div>

					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex items-start justify-between gap-2">
							<div class="flex items-center gap-1.5 flex-wrap min-w-0">
								<span class="text-[17px] md:text-base font-bold text-[var(--deep-text)] truncate">{resolvedBotName}</span>
								{#each customBadges as b, idx (`${b.text}:${idx}`)}
									<span class="chat-role-badge chat-role-badge--{b.color}">{b.text}</span>
								{/each}
							</div>
							<button
								type="button"
								class="shrink-0 inline-flex items-center justify-center size-7 rounded-lg text-[var(--chat-meta-color)] hover:text-[var(--deep-text)] bg-black/5 hover:bg-black/10 dark:bg-white/6 dark:hover:bg-white/12 border-none cursor-pointer transition-colors disabled:opacity-50"
								aria-label="刷新状态"
								disabled={dashboardLoading || busyAction !== null}
								onclick={() => refreshDashboard()}
							>
								<svg class="size-3.5 {dashboardLoading ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
									<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
									<path d="M21 3v5h-5" />
								</svg>
							</button>
						</div>

						{#if settingsDraft}
							{@const draftStatusText = (settingsDraft.profile.status ?? "").trim()}
							<div class="flex items-center gap-2 flex-wrap">
								<button
									bind:this={statusTriggerEl}
									type="button"
									class="chat-profile-status-pill max-w-full min-w-0 {draftStatusText ? 'is-active' : ''}"
									aria-expanded={statusDropdownOpen}
									aria-haspopup="dialog"
									disabled={busyAction !== null}
									onclick={toggleAiStatusDropdown}
								>
									{#if settingsDraft.behavior.paused}
										<span class="size-2 rounded-full bg-neutral-400 shrink-0" aria-hidden="true"></span>
									{:else}
										<span class="chat-profile-status-dot" aria-hidden="true"></span>
									{/if}
									<span class="min-w-0 truncate">
										{draftStatusText || (settingsDraft.behavior.paused ? "离线 · 设置状态" : "在线 · 设置状态")}
									</span>
									<svg
										class="size-3 opacity-70 transition-transform duration-150 {statusDropdownOpen ? 'rotate-180' : ''}"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2.2"
										stroke-linecap="round"
										stroke-linejoin="round"
										aria-hidden="true"
									>
										<path d="m6 9 6 6 6-6" />
									</svg>
								</button>
							</div>
						{:else if dashboardPending}
							<div class="h-6 w-20 rounded-full bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
						{:else}
							<div class="text-xs text-[var(--chat-meta-color)] truncate">
								{statusText || (isOnline ? (isAway ? "离开" : "在线") : "离线")}
							</div>
						{/if}
					</div>
				</div>

				{#if dashboardError && !dashboard}
					<div class="rounded-lg border border-red-500/20 bg-red-500/5 p-2.5 text-xs text-red-600 dark:text-red-300 space-y-2" role="alert">
						<p class="m-0 leading-relaxed">{dashboardError}</p>
						<button type="button" class={secondaryButtonClass} disabled={dashboardLoading} onclick={() => refreshDashboard()}>
							{dashboardLoading ? "重试中…" : "重试加载"}
						</button>
					</div>
				{:else if dashboardPending}
					<div class="pt-2.5 border-t border-(--chat-divider-color)/60 space-y-2 text-xs" aria-busy="true" aria-label="正在加载服务状态">
						{#each ["Matrix 账号", "当前模型", "任务队列", "累计点歌"] as label, index (label)}
							<div class="flex items-center justify-between gap-2 {index === 0 ? 'min-h-5' : ''}">
								<span class="text-[var(--chat-meta-color)]">{label}</span>
								<div class="h-3 rounded bg-black/8 dark:bg-white/8 motion-safe:animate-pulse {index < 2 ? 'w-1/2' : 'w-1/4'}"></div>
							</div>
						{/each}
					</div>
					<div class="pt-2.5 border-t border-(--chat-divider-color)/60 flex items-center justify-between gap-2">
						<span class="text-xs font-medium text-[var(--deep-text)]">启用 AI 助手</span>
						<div class="h-5 w-9 rounded-full bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
					</div>
				{:else if dashboard}
					{#if dashboard.configuration.profileSync.state === 'failed' || dashboard.configuration.profileSync.error}
						<p class="m-0 rounded-lg bg-red-500/8 px-2.5 py-1.5 text-[11px] leading-relaxed text-red-600 dark:text-red-300" role="status">
							{dashboard.configuration.profileSync.error || "资料同步失败，请稍后重试。"}
						</p>
					{:else if dashboard.configuration.profileSync.state === 'pending'}
						<p class="m-0 rounded-lg bg-black/5 dark:bg-white/6 px-2.5 py-1.5 text-[11px] text-[var(--chat-meta-color)]" role="status">
							资料正在同步中…
						</p>
					{/if}

					<dl class="m-0 pt-2.5 border-t border-(--chat-divider-color)/60 space-y-2 text-xs">
						<div class="flex items-center justify-between gap-2">
							<dt class="text-[var(--chat-meta-color)] shrink-0">Matrix 账号</dt>
							<dd class="m-0 flex items-center gap-1 min-w-0">
								<span class="font-mono text-[var(--deep-text)] truncate select-none">{matchedBotId}</span>
								<button
									type="button"
									class="inline-flex items-center justify-center size-5 rounded text-[var(--chat-meta-color)] hover:text-(--primary) hover:bg-(--primary)/10 border-none bg-transparent cursor-pointer shrink-0 transition-colors"
									aria-label="复制 Matrix 账号"
									onclick={() => void copyBotId()}
								>
									{#if botIdCopied}
										<svg class="size-3 text-emerald-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<path d="M20 6 9 17l-5-5" />
										</svg>
									{:else}
										<svg class="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
											<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
										</svg>
									{/if}
								</button>
							</dd>
						</div>
						<div class="flex items-center justify-between gap-2">
							<dt class="text-[var(--chat-meta-color)] shrink-0">当前模型</dt>
							<dd class="m-0 font-mono text-[var(--deep-text)] truncate">
								{dashboard.runtime.modelId}
							</dd>
						</div>
						<div class="flex items-center justify-between gap-2">
							<dt class="text-[var(--chat-meta-color)] shrink-0">任务队列</dt>
							<dd class="m-0 text-[var(--deep-text)] tabular-nums">
								运行 {formatCount(dashboard.runtime.queue.running)} · 排队 {formatCount(dashboard.runtime.queue.queued)}
							</dd>
						</div>
						<div class="flex items-center justify-between gap-2">
							<dt class="text-[var(--chat-meta-color)] shrink-0">累计点歌</dt>
							<dd class="m-0 text-[var(--deep-text)] tabular-nums">
								{pendingHistory ? "—" : formatCount(totalSongRequests)} 首
							</dd>
						</div>
					</dl>

					{#if settingsDraft}
						<div class="pt-2.5 border-t border-(--chat-divider-color)/60 flex items-center justify-between gap-2">
							<span class="text-xs font-medium text-[var(--deep-text)]">启用 AI 助手</span>
							<button
								type="button"
								role="switch"
								aria-checked={!settingsDraft.behavior.paused}
								aria-label="切换启用 AI 助手"
								disabled={busyAction !== null}
								class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
								onclick={() => {
									if (!settingsDraft || busyAction !== null) return;
									settingsDraft.behavior.paused = !settingsDraft.behavior.paused;
								}}
							>
								<span class="chat-switch-track {!settingsDraft.behavior.paused ? 'checked' : ''}" aria-hidden="true">
									<span class="chat-switch-thumb"></span>
								</span>
							</button>
						</div>
					{/if}
				{/if}
			</div>

			<!-- 归属互联茶室（复用统一名片片段） -->
			{@render siteOrigin?.()}

			<!-- 2. 今日额度 -->
			{#if dashboardPending}
				<div class="rounded-xl bg-(--btn-regular-bg) p-3.5 border border-black/5 dark:border-white/10 space-y-2.5">
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-bold text-[var(--deep-text)]">今日额度</span>
						<div class="h-6 w-20 rounded-md bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
					</div>
					<ChatUserDetailSkeleton section="quota" />
				</div>
			{:else if dashboard}
				{@const quota = dashboard.runtime.quota}
				{@const quotaRows = [
					{ label: "每日请求", metric: quota.dailyRequests },
					{ label: "每日 Token", metric: quota.dailyTokens },
					{ label: "每分 Token", metric: quota.minuteTokens },
					...(quota.minuteRequests ? [{ label: "每分请求", metric: quota.minuteRequests }] : []),
				]}
				<div class="rounded-xl bg-(--btn-regular-bg) p-3.5 border border-black/5 dark:border-white/10 space-y-2.5">
					<div class="flex items-center justify-between gap-2">
						<div class="flex items-center gap-1.5 min-w-0">
							<span class="text-xs font-bold text-[var(--deep-text)]">今日额度</span>
							{#if quota.dailyExhausted}
								<span class="rounded-md bg-red-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-300">
									UTC 已熔断
								</span>
							{/if}
						</div>
						<button
							type="button"
							class="chat-detail-row-action shrink-0"
							disabled={busyAction !== null || dashboardLoading}
							onclick={() => void runQuotaProbe()}
						>
							{busyAction === "quota" ? "检测中…" : "检测实时额度"}
						</button>
					</div>

					<div class="space-y-2">
						{#each quotaRows as row (row.label)}
							{@const pct = computeMetricPercent(row.metric)}
							<div class="space-y-1">
								<div class="flex items-center justify-between gap-2 text-[11px]">
									<span class="text-[var(--chat-meta-color)]">{row.label}</span>
									<span class="font-medium text-[var(--deep-text)] tabular-nums">{formatMetricCompact(row.metric)}</span>
								</div>
								<div class="h-1.5 w-full rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
									<div
										class="h-full rounded-full transition-all duration-300 {pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-(--primary)'}"
										style="width: {pct}%"
									></div>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}
			</div>

			<!-- 3. 左栏固定底部快捷操作 -->
			<div class="shrink-0 px-4 pb-4 pt-2.5 md:border-t md:border-(--chat-divider-color)/60 flex items-center bg-[var(--skin-surface)]">
				<button
					type="button"
					disabled={!canMention}
					class={canMention
						? "chat-send-btn chat-member-card-primary-btn flex-1 h-9! rounded-xl! text-xs! truncate px-3!"
						: "chat-dialog-secondary-action chat-member-card-primary-btn flex-1 h-9 rounded-xl text-xs text-[var(--chat-meta-color)] bg-black/5 dark:bg-white/5 opacity-55 cursor-not-allowed border-none select-none truncate px-3"}
					onclick={() => {
						if (!canMention) return;
						onMention?.(resolvedBotName);
					}}
				>
					{canMention ? `@ ${resolvedBotName}` : `仅${interconnectRoomName}可 @`}
				</button>
			</div>
		</aside>

		<!-- 右栏：4+1 扁平管理工作台 + 常驻底部保存条 -->
		<div class="w-full md:min-w-0 md:min-h-0 flex flex-col">
			<!-- 顶部 Tab 条 -->
			<div class="shrink-0 sticky top-0 z-10 bg-[var(--skin-surface)] backdrop-blur-md md:static flex items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-2.5 border-b border-(--chat-divider-color)">
				<div class="chat-detail-tabs w-full md:w-auto min-w-0" role="tablist" aria-label="AI 助手管理标签页">
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "persona"}
						class="chat-detail-tab {activeTab === 'persona' ? 'is-active' : ''}"
						onclick={() => (activeTab = "persona")}
					>
						资料与人设
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "behavior"}
						class="chat-detail-tab {activeTab === 'behavior' ? 'is-active' : ''}"
						onclick={() => (activeTab = "behavior")}
					>
						能力与范围
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "runtime"}
						class="chat-detail-tab {activeTab === 'runtime' ? 'is-active' : ''}"
						onclick={() => (activeTab = "runtime")}
					>
						<span>运行与任务</span>
						{#if dashboard && dashboard.tasks.length > 0}
							<span class="opacity-80 tabular-nums text-[11px]">{dashboard.tasks.length}</span>
						{/if}
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "preview"}
						class="chat-detail-tab {activeTab === 'preview' ? 'is-active' : ''}"
						onclick={() => (activeTab = "preview")}
					>
						试聊预览
					</button>
					{#if badgeManager}
						<button
							type="button"
							role="tab"
							aria-selected={activeTab === "badges"}
							class="chat-detail-tab {activeTab === 'badges' ? 'is-active' : ''}"
							onclick={() => (activeTab = "badges")}
						>
							成员管理
						</button>
					{/if}
				</div>
			</div>

			<!-- 轻量化反馈提示条 -->
			{#if actionError || actionNotice || avatarUploadBusy || avatarUploadError || avatarUploadNotice}
				<div class="shrink-0 px-4 pt-2.5 space-y-1.5">
					{#if actionError}
						<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/20 bg-red-500/8 px-3 py-2 text-xs text-red-700 dark:text-red-300" role="alert">
							<span class="min-w-0 flex-1">{actionError}</span>
							{#if conflict}
								<button
									type="button"
									class="text-xs font-semibold underline underline-offset-2 bg-transparent border-none cursor-pointer p-0 text-current shrink-0"
									disabled={busyAction !== null}
									onclick={() => refreshDashboard()}
								>
									加载最新配置
								</button>
							{/if}
						</div>
					{/if}
					{#if actionNotice}
						<p class="m-0 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300" role="status">
							{actionNotice}
						</p>
					{/if}
					{#if avatarUploadBusy || avatarUploadError || avatarUploadNotice}
						<p
							class="m-0 rounded-lg px-3 py-1.5 text-xs {avatarUploadError
								? 'bg-red-500/8 text-red-700 dark:text-red-300'
								: 'bg-black/5 dark:bg-white/6 text-[var(--chat-meta-color)]'}"
							role={avatarUploadError ? "alert" : "status"}
						>
							{avatarUploadError || avatarUploadNotice}
						</p>
					{/if}
				</div>
			{/if}

			<!-- 右栏主滚动内容区 -->
			<div class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar chat-scrollbar-stable p-4 space-y-4">
				{#if activeTab === "badges" && badgeManager}
					{@render badgeManager()}
				{:else if dashboardError && !dashboard}
					<div class="rounded-xl bg-(--btn-regular-bg) p-6 text-center space-y-2">
						<p class="m-0 text-xs text-red-600 dark:text-red-300">{dashboardError}</p>
						<button type="button" class={secondaryButtonClass} disabled={dashboardLoading} onclick={() => refreshDashboard()}>
							{dashboardLoading ? "正在重试…" : "重试加载"}
						</button>
					</div>
				{:else if !dashboard || !settingsDraft}
					{#if activeTab === "persona"}
						<ChatUserDetailSkeleton section="persona" />
					{:else if activeTab === "behavior"}
						<div class="space-y-4" aria-busy="true" aria-label="正在加载行为设置">
							<div class="space-y-2.5">
								<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">功能开关</h4>
								<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
									{#each Array(9) as _, index (index)}
										<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10 motion-safe:animate-pulse">
											<div class="h-3 w-1/2 rounded bg-black/8 dark:bg-white/8"></div>
											<div class="h-5 w-9 rounded-full bg-black/8 dark:bg-white/8"></div>
										</div>
									{/each}
								</div>
							</div>
							{#each ["触发方式与主动插话", "访问范围", "上下文与输出预算"] as title (title)}
								<div class="space-y-2.5">
									<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">{title}</h4>
									<div class="h-32 rounded-xl bg-(--btn-regular-bg) motion-safe:animate-pulse"></div>
								</div>
							{/each}
						</div>
					{:else if activeTab === "preview"}
						<div class="space-y-1.5" aria-busy="true">
							<span class="text-xs font-bold text-[var(--deep-text)]">测试输入</span>
							<div class="h-24 rounded-lg bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
							<div class="ml-auto h-8 w-20 rounded-lg bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
						</div>
					{:else}
						<div class="space-y-3" aria-busy="true" aria-label="正在加载任务记录">
							<div class="h-8 w-full rounded-lg bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
							{#each [1, 2, 3, 4] as row (row)}
								<div class="h-20 rounded-xl bg-(--btn-regular-bg) motion-safe:animate-pulse"></div>
							{/each}
						</div>
					{/if}
				{:else if activeTab === "persona"}
					<div class="space-y-4">
						<!-- 卡片 1：基础资料 -->
						<section class="rounded-xl bg-(--btn-regular-bg) p-4 border border-black/5 dark:border-white/10 space-y-3.5">
							<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">基础资料</h4>
							<div class="grid grid-cols-1 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-3.5 items-stretch">
								<div class="flex flex-col gap-3 min-w-0">
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-2">
											<span class="text-xs font-medium text-[var(--chat-meta-color)]">昵称</span>
											<span class="text-[11px] text-[var(--chat-meta-color)]">站外自动附加「 · 冷汐的杂货铺」</span>
										</div>
										<input
											class={fieldClass}
											type="text"
											maxlength="80"
											bind:value={settingsDraft.profile.nickname}
											disabled={busyAction !== null}
										/>
									</label>

									<label class="flex flex-col flex-1 min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-2">
											<span class="text-xs font-medium text-[var(--chat-meta-color)]">服务简介</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
												{settingsDraft.profile.bio.length} / 1000
											</span>
										</div>
										<textarea
											class={fieldClass + " flex-1 min-h-16 resize-y leading-relaxed"}
											rows="2"
											maxlength="1000"
											bind:value={settingsDraft.profile.bio}
											disabled={busyAction !== null}
										></textarea>
									</label>
								</div>

								<label class="flex flex-col min-w-0 space-y-1.5">
									<div class="flex items-center justify-between gap-2">
										<span class="text-xs font-medium text-[var(--chat-meta-color)]">称呼别名</span>
										<span class="text-[11px] text-[var(--chat-meta-color)]">每行一个 · 最多 10 个</span>
									</div>
									<textarea
										class={fieldClass + " flex-1 min-h-24 resize-y leading-relaxed"}
										rows="4"
										bind:value={aliasesText}
										disabled={busyAction !== null}
									></textarea>
								</label>
							</div>
						</section>

						<!-- 卡片 2：人设与风格 -->
						<section class="rounded-xl bg-(--btn-regular-bg) p-4 border border-black/5 dark:border-white/10 space-y-3.5">
							<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">人设与风格</h4>
							<label class="block min-w-0 space-y-1.5">
								<div class="flex items-center justify-between gap-2">
									<span class="text-xs font-medium text-[var(--chat-meta-color)]">人设说明</span>
									<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
										{settingsDraft.persona.instructions.length} / 6000
									</span>
								</div>
								<textarea
									class={fieldClass + " min-h-36 resize-y leading-relaxed"}
									maxlength="6000"
									bind:value={settingsDraft.persona.instructions}
									disabled={busyAction !== null}
								></textarea>
							</label>

							<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
								<div class="space-y-1.5">
									<span class="block text-xs font-medium text-[var(--chat-meta-color)]">回答长度</span>
									<div class="grid grid-cols-3 gap-0.5 rounded-lg border border-black/5 bg-black/5 p-0.5 dark:border-white/10 dark:bg-white/5">
										{#each [
											{ value: "concise", label: "简洁" },
											{ value: "balanced", label: "均衡" },
											{ value: "detailed", label: "详细" },
										] as opt (opt.value)}
											<button
												type="button"
												disabled={busyAction !== null}
												class="min-h-7 rounded-md px-1.5 text-xs font-medium border-none transition-all cursor-pointer disabled:opacity-50
													{settingsDraft.persona.responseStyle === opt.value
														? 'bg-[var(--primary)] text-white shadow-xs font-semibold'
														: 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100'}"
												aria-pressed={settingsDraft.persona.responseStyle === opt.value}
												onclick={() => {
													if (settingsDraft) settingsDraft.persona.responseStyle = opt.value as "concise" | "balanced" | "detailed";
												}}
											>
												{opt.label}
											</button>
										{/each}
									</div>
								</div>

								<div class="space-y-1.5">
									<span class="block text-xs font-medium text-[var(--chat-meta-color)]">活泼程度</span>
									<div class="grid grid-cols-3 gap-0.5 rounded-lg border border-black/5 bg-black/5 p-0.5 dark:border-white/10 dark:bg-white/5">
										{#each [
											{ value: "low", label: "克制" },
											{ value: "normal", label: "适中" },
											{ value: "high", label: "活泼" },
										] as opt (opt.value)}
											<button
												type="button"
												disabled={busyAction !== null}
												class="min-h-7 rounded-md px-1.5 text-xs font-medium border-none transition-all cursor-pointer disabled:opacity-50
													{settingsDraft.persona.playfulness === opt.value
														? 'bg-[var(--primary)] text-white shadow-xs font-semibold'
														: 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100'}"
												aria-pressed={settingsDraft.persona.playfulness === opt.value}
												onclick={() => {
													if (settingsDraft) settingsDraft.persona.playfulness = opt.value as "low" | "normal" | "high";
												}}
											>
												{opt.label}
											</button>
										{/each}
									</div>
								</div>
							</div>

							<div class="pt-3 border-t border-(--chat-divider-color)/60 flex items-center justify-between gap-2">
								<span class="text-xs font-medium text-[var(--deep-text)]">允许使用颜文字</span>
								<button
									type="button"
									role="switch"
									aria-checked={settingsDraft.persona.emoticons}
									aria-label="切换允许使用颜文字"
									disabled={busyAction !== null}
									class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
									onclick={() => {
										if (settingsDraft) settingsDraft.persona.emoticons = !settingsDraft.persona.emoticons;
									}}
								>
									<span class="chat-switch-track {settingsDraft.persona.emoticons ? 'checked' : ''}" aria-hidden="true">
										<span class="chat-switch-thumb"></span>
									</span>
								</button>
							</div>

							<label class="block min-w-0 space-y-1.5 pt-3 border-t border-(--chat-divider-color)/60">
								<div class="flex items-center justify-between gap-2">
									<span class="text-xs font-medium text-[var(--chat-meta-color)]">附加系统指令（可选）</span>
									<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
										{(settingsDraft.persona.extraSystemInstructions ?? "").length} / 2000
									</span>
								</div>
								<textarea
									class={fieldClass + " min-h-20 resize-y leading-relaxed"}
									maxlength="2000"
									placeholder="追加到人设之后的额外系统指令（不影响权限或安全边界）"
									bind:value={settingsDraft.persona.extraSystemInstructions}
									disabled={busyAction !== null}
								></textarea>
							</label>

							{#if dashboard.runtime.effectiveSystemPrompt}
								<details class="pt-3 border-t border-(--chat-divider-color)/60">
									<summary class="cursor-pointer text-xs font-medium text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]">
										查看当前完整生效系统提示词（只读）
									</summary>
									<pre class="m-0 mt-2 max-h-60 overflow-y-auto custom-scrollbar whitespace-pre-wrap break-words rounded-lg border border-black/5 bg-black/4 p-3 text-[11px] leading-relaxed text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5">{dashboard.runtime.effectiveSystemPrompt}</pre>
								</details>
							{/if}
						</section>
					</div>
				{:else if activeTab === "behavior"}
					<div class="space-y-4">
						<!-- 功能开关 -->
						<section class="space-y-2.5">
							<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">功能开关</h4>
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">文章查询</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.articlesEnabled}
										aria-label="切换文章查询"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.articlesEnabled = !settingsDraft.behavior.articlesEnabled;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.articlesEnabled ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">聊天总结</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.chatSummaryEnabled}
										aria-label="切换聊天总结"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.chatSummaryEnabled = !settingsDraft.behavior.chatSummaryEnabled;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.chatSummaryEnabled ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">成员资料查询</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.memberLookupEnabled}
										aria-label="切换成员资料查询"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.memberLookupEnabled = !settingsDraft.behavior.memberLookupEnabled;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.memberLookupEnabled ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">站内 #闲聊</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.siteChatEnabled !== false}
										aria-label="切换站内闲聊"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.siteChatEnabled = settingsDraft.behavior.siteChatEnabled === false;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.siteChatEnabled !== false ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">非加密 Matrix 私聊</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.dmEnabled !== false}
										aria-label="切换非加密私聊"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.dmEnabled = settingsDraft.behavior.dmEnabled === false;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.dmEnabled !== false ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">评论区自动回复</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.commentAutoReplyEnabled === true}
										aria-label="切换评论区自动回复"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.commentAutoReplyEnabled = !settingsDraft.behavior.commentAutoReplyEnabled;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.commentAutoReplyEnabled === true ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">流式渐进回复</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.streamingEnabled !== false}
										aria-label="切换流式渐进回复"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.streamingEnabled = settingsDraft.behavior.streamingEnabled === false;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.streamingEnabled !== false ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">历史高级检索</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.historySearchEnabled !== false}
										aria-label="切换历史高级检索"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.historySearchEnabled = settingsDraft.behavior.historySearchEnabled === false;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.historySearchEnabled !== false ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="flex items-center justify-between gap-2 rounded-xl border border-black/5 bg-(--btn-regular-bg) px-3.5 py-2.5 dark:border-white/10">
									<span class="text-xs font-medium text-[var(--deep-text)]">点歌台助手</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.musicEnabled !== false}
										aria-label="切换点歌台助手"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.musicEnabled = settingsDraft.behavior.musicEnabled === false;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.musicEnabled !== false ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>
							</div>
						</section>

						<!-- 触发方式与主动插话 -->
						<section class="space-y-2.5">
							<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">触发方式与主动插话</h4>
							<div class="rounded-xl border border-black/5 bg-(--btn-regular-bg) p-3.5 space-y-3 dark:border-white/10">
								<div class="grid grid-cols-2 gap-1 rounded-lg border border-black/5 bg-black/5 p-0.5 dark:border-white/10 dark:bg-white/5">
									{#each [
										{ value: "mention_only", label: "仅 @ 与回复触发（默认）" },
										{ value: "mention_and_proactive", label: "@、回复与冷却内主动插话" },
									] as modeOpt (modeOpt.value)}
										<button
											type="button"
											disabled={busyAction !== null}
											class="min-h-8 rounded-md px-2 text-xs font-medium border-none transition-all cursor-pointer disabled:opacity-50
												{(settingsDraft.behavior.triggerMode ?? 'mention_only') === modeOpt.value
													? 'bg-[var(--primary)] text-white shadow-xs font-semibold'
													: 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100'}"
											aria-pressed={(settingsDraft.behavior.triggerMode ?? "mention_only") === modeOpt.value}
											onclick={() => {
												if (settingsDraft) settingsDraft.behavior.triggerMode = modeOpt.value as "mention_only" | "mention_and_proactive";
											}}
										>
											{modeOpt.label}
										</button>
									{/each}
								</div>
								{#if settingsDraft.behavior.triggerMode === "mention_and_proactive"}
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">主动插话冷却时间</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">60–3600 秒</span>
										</div>
										<input class={fieldClass} type="number" min="60" max="3600" step="10" bind:value={settingsDraft.behavior.proactiveCooldownSeconds} disabled={busyAction !== null} />
									</label>
								{/if}
							</div>
						</section>

						<!-- 访问范围 -->
						<section class="space-y-2.5">
							<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">访问范围</h4>
							<div class="rounded-xl border border-black/5 bg-(--btn-regular-bg) p-3.5 space-y-3 dark:border-white/10">
								<div class="flex items-center justify-between gap-2">
									<span class="text-xs font-medium text-[var(--deep-text)]">允许所有成员使用</span>
									<button
										type="button"
										role="switch"
										aria-checked={settingsDraft.behavior.allowAllMembers}
										aria-label="切换允许所有成员使用"
										disabled={busyAction !== null}
										class="p-0 border-none bg-transparent shrink-0 cursor-pointer disabled:opacity-50"
										onclick={() => {
											if (settingsDraft) settingsDraft.behavior.allowAllMembers = !settingsDraft.behavior.allowAllMembers;
										}}
									>
										<span class="chat-switch-track {settingsDraft.behavior.allowAllMembers ? 'checked' : ''}" aria-hidden="true">
											<span class="chat-switch-thumb"></span>
										</span>
									</button>
								</div>

								<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-(--chat-divider-color)/60">
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1">
											<span class="text-xs font-medium text-[var(--chat-meta-color)]">允许的用户 ID</span>
											<span class="text-[11px] text-[var(--chat-meta-color)]">每行一个</span>
										</div>
										<textarea
											class={fieldClass + " min-h-20 resize-y font-mono"}
											bind:value={allowedUsersText}
											disabled={busyAction !== null}
										></textarea>
									</label>
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1">
											<span class="text-xs font-medium text-[var(--chat-meta-color)]">允许的房间 ID</span>
											<span class="text-[11px] text-[var(--chat-meta-color)]">每行一个</span>
										</div>
										<textarea
											class={fieldClass + " min-h-20 resize-y font-mono"}
											bind:value={roomIdsText}
											disabled={busyAction !== null}
										></textarea>
									</label>
								</div>
							</div>
						</section>

						<!-- 上下文与输出预算 -->
						<section class="space-y-2.5">
							<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">上下文与输出预算</h4>
							<div class="rounded-xl border border-black/5 bg-(--btn-regular-bg) p-3.5 space-y-3 dark:border-white/10">
								<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">上下文轮数</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">0–10</span>
										</div>
										<input class={fieldClass} type="number" min="0" max="10" step="1" bind:value={settingsDraft.behavior.historyTurns} disabled={busyAction !== null} />
									</label>
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">上下文字符</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">0–4000</span>
										</div>
										<input class={fieldClass} type="number" min="0" max="4000" step="1" bind:value={settingsDraft.behavior.historyCharacters} disabled={busyAction !== null} />
									</label>
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">最大输出</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">64–1024</span>
										</div>
										<input class={fieldClass} type="number" min="64" max="1024" step="1" bind:value={settingsDraft.behavior.maxOutputTokens} disabled={busyAction !== null} />
									</label>
								</div>
								<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-(--chat-divider-color)/60">
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">默认历史消息</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">1–100</span>
										</div>
										<input class={fieldClass} type="number" min="1" max="100" step="1" bind:value={settingsDraft.behavior.defaultHistoryMessages} disabled={busyAction !== null} />
									</label>
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">最大历史消息</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">1–100</span>
										</div>
										<input class={fieldClass} type="number" min="1" max="100" step="1" bind:value={settingsDraft.behavior.maxHistoryMessages} disabled={busyAction !== null} />
									</label>
								</div>
								<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-(--chat-divider-color)/60">
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">日请求预警阈值</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">50–99%</span>
										</div>
										<input class={fieldClass} type="number" min="50" max="99" step="1" bind:value={settingsDraft.behavior.dailyWarningThresholdPercent} disabled={busyAction !== null} />
									</label>
									<label class="block min-w-0 space-y-1.5">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-xs font-medium text-[var(--deep-text)]">分钟 Token 预警阈值</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">50–99%</span>
										</div>
										<input class={fieldClass} type="number" min="50" max="99" step="1" bind:value={settingsDraft.behavior.minuteWarningThresholdPercent} disabled={busyAction !== null} />
									</label>
								</div>
							</div>
						</section>
					</div>
				{:else if activeTab === "preview"}
					<div class="space-y-3.5">
						<label class="block space-y-1.5">
							<span class="text-xs font-bold text-[var(--deep-text)]">测试输入</span>
							<textarea
								class={fieldClass + " min-h-24 resize-y leading-relaxed"}
								maxlength="6000"
								bind:value={previewText}
								placeholder="输入消息，测试当前人设与回复风格…"
								disabled={previewBusy}
							></textarea>
						</label>

						<div class="flex flex-wrap items-center justify-between gap-2">
							<div>
								{#if draftIsDirty}
									<span class="inline-flex items-center gap-1 rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
										基于未保存草稿
									</span>
								{/if}
							</div>
							<button
								type="button"
								class={actionButtonClass}
								disabled={previewBusy || !previewText.trim() || !settingsDraft}
								onclick={runPreview}
							>
								{previewBusy ? "生成中…" : "运行预览"}
							</button>
						</div>

						{#if previewError}
							<p class="m-0 rounded-lg bg-red-500/8 px-3 py-2 text-xs text-red-700 dark:text-red-300" role="alert">
								{previewError}
							</p>
						{/if}

						{#if previewResult}
							<div class="rounded-xl border border-black/5 bg-(--btn-regular-bg) p-4 space-y-2.5 dark:border-white/10" aria-live="polite">
								<div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--chat-meta-color)]">
									<div class="flex items-center gap-2">
										<span class="text-xs font-semibold text-[var(--deep-text)]">{resolvedBotName}</span>
										{#if previewOutdated}
											<span class="rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
												草稿已更新
											</span>
										{/if}
									</div>
									<span class="tabular-nums">
										{formatElapsed(previewResult.elapsedMs)} · 输入 {formatCount(previewResult.usage.inputTokens)} / 输出 {formatCount(previewResult.usage.outputTokens)} tokens
									</span>
								</div>
								<div class="rounded-lg bg-black/3 dark:bg-white/5 px-3.5 py-2.5">
									<p class="m-0 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--deep-text)]">
										{previewResult.answer || "模型没有返回文字。"}
									</p>
								</div>
							</div>
						{/if}
					</div>
				{:else if activeTab === "runtime"}
					<div class="space-y-3.5">
						<!-- 次级分类栏 -->
						<div class="inline-flex items-center gap-1 rounded-xl bg-(--btn-regular-bg) p-1" role="tablist" aria-label="运行记录分类">
							<button
								type="button"
								role="tab"
								aria-selected={runtimeSubTab === "tasks"}
								disabled={runtimeTasksDisabled}
								class={getRuntimeSubTabClass(runtimeSubTab === "tasks", runtimeTasksDisabled)}
								onclick={() => {
									if (!runtimeTasksDisabled) runtimeSubTab = "tasks";
								}}
							>
								<span>最近任务</span>
								<span class="text-[11px] tabular-nums {runtimeSubTab === 'tasks' ? 'opacity-85' : 'opacity-70'}">{dashboard.tasks.length}</span>
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={runtimeSubTab === "actions"}
								disabled={runtimeActionsDisabled}
								class={getRuntimeSubTabClass(runtimeSubTab === "actions", runtimeActionsDisabled)}
								onclick={() => {
									if (!runtimeActionsDisabled) runtimeSubTab = "actions";
								}}
							>
								<span>操作记录</span>
								<span class="text-[11px] tabular-nums {runtimeSubTab === 'actions' ? 'opacity-85' : 'opacity-70'}">{dashboard.actionLogs?.length ?? 0}</span>
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={runtimeSubTab === "tracks"}
								disabled={runtimeTracksDisabled}
								class={getRuntimeSubTabClass(runtimeSubTab === "tracks", runtimeTracksDisabled)}
								onclick={() => {
									if (!runtimeTracksDisabled) runtimeSubTab = "tracks";
								}}
							>
								<span>点歌历史</span>
								<span class="text-[11px] tabular-nums {runtimeSubTab === 'tracks' ? 'opacity-85' : 'opacity-70'}">{pendingHistory ? "—" : totalSongRequests}</span>
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={runtimeSubTab === "breakdown"}
								disabled={runtimeBreakdownDisabled}
								class={getRuntimeSubTabClass(runtimeSubTab === "breakdown", runtimeBreakdownDisabled)}
								onclick={() => {
									if (!runtimeBreakdownDisabled) runtimeSubTab = "breakdown";
								}}
							>
								<span>今日明细</span>
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={runtimeSubTab === "messages"}
								disabled={runtimeMessagesDisabled}
								class={getRuntimeSubTabClass(runtimeSubTab === "messages", runtimeMessagesDisabled)}
								onclick={() => {
									if (!runtimeMessagesDisabled) runtimeSubTab = "messages";
								}}
							>
								<span>最近发言</span>
								<span class="text-[11px] tabular-nums {runtimeSubTab === 'messages' ? 'opacity-85' : 'opacity-70'}">{pendingHistory ? "—" : totalMessageCount}</span>
							</button>
						</div>

						{#if pendingHistory && (runtimeSubTab === "tracks" || runtimeSubTab === "messages")}
							{@render pendingHistory()}
						{:else if runtimeSubTab === "tasks"}
							{#if taskNotice}
								<p class="m-0 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300" role="status">
									{taskNotice}
								</p>
							{/if}

							{#if dashboard.tasks.length === 0}
								<div class="rounded-xl bg-(--btn-regular-bg)/70 py-10 text-center text-xs text-[var(--chat-meta-color)]">
									暂无任务记录
								</div>
							{:else}
								<ul class="m-0 list-none space-y-2 p-0">
									{#each dashboard.tasks as task (task.id)}
										<li class="rounded-xl border border-black/5 bg-(--btn-regular-bg) p-3.5 space-y-2 dark:border-white/10">
											<div class="flex items-center justify-between gap-2">
												<div class="flex items-center gap-1.5 min-w-0 flex-wrap">
													<span class="text-xs font-semibold text-[var(--deep-text)]">{formatOperationName(task.operation)}</span>
													<span class="rounded-md px-2 py-0.5 text-[11px] font-medium {taskStatusBadgeClass(task.status)}">
														{formatTaskStatus(task.status)}
													</span>
													{#if formatTaskSource(task.source)}
														<span class="rounded-md bg-black/5 dark:bg-white/8 px-2 py-0.5 text-[11px] text-[var(--chat-meta-color)]">
															{formatTaskSource(task.source)}
														</span>
													{/if}
													{#if task.deliveryStatus === "pending"}
														<span class="rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
															待投递
														</span>
													{/if}
												</div>
												<div class="flex items-center gap-2 shrink-0">
													<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
														{formatLocalTime(task.createdAt)}
													</span>
													{#if taskCanCancel(task)}
														<button
															type="button"
															class="chat-detail-row-action"
															disabled={Boolean(cancellingTasks[task.id])}
															onclick={() => cancelTask(task)}
														>
															{cancellingTasks[task.id] ? "提交中…" : "取消"}
														</button>
													{/if}
												</div>
											</div>

											<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--chat-meta-color)] tabular-nums">
												<span>耗时 {formatElapsed(task.elapsedMs)}</span>
												<span aria-hidden="true">·</span>
												<span>Token {formatCount(task.usage.inputTokens)} / {formatCount(task.usage.outputTokens)}</span>
												{#if task.phase}
													<span aria-hidden="true">·</span>
													<span>{formatPhase(task.phase)}</span>
												{/if}
											</div>

											{#if task.error}
												<p class="m-0 text-xs text-red-600 dark:text-red-300">
													{formatTaskError(task.error)}
												</p>
											{/if}
										</li>
									{/each}
								</ul>
							{/if}
						{:else if runtimeSubTab === "actions"}
							{#if !dashboard.actionLogs || dashboard.actionLogs.length === 0}
								<div class="rounded-xl bg-(--btn-regular-bg)/70 py-10 text-center text-xs text-[var(--chat-meta-color)]">
									暂无 AI 工具操作记录
								</div>
							{:else}
								<ul class="m-0 list-none space-y-2 p-0">
									{#each dashboard.actionLogs as log (log.id)}
										<li class="rounded-xl border border-black/5 bg-(--btn-regular-bg) p-3.5 space-y-1.5 dark:border-white/10">
											<div class="flex items-center justify-between gap-2">
												<div class="flex items-center gap-1.5 min-w-0 flex-wrap">
													<span class="text-xs font-semibold text-[var(--deep-text)]">{formatActionToolName(log.tool)}</span>
													<span class="rounded-md px-2 py-0.5 text-[11px] font-medium {log.ok ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' : 'bg-red-500/12 text-red-600 dark:text-red-400'}">
														{log.ok ? "成功" : "失败"}
													</span>
													{#if formatTaskSource(log.source)}
														<span class="rounded-md bg-black/5 dark:bg-white/8 px-2 py-0.5 text-[11px] text-[var(--chat-meta-color)]">
															{formatTaskSource(log.source)}
														</span>
													{/if}
													{#if log.errorCode}
														<span class="rounded-md bg-red-500/8 px-1.5 py-0.5 font-mono text-[10px] text-red-600 dark:text-red-300">
															{log.errorCode}
														</span>
													{/if}
												</div>
												<div class="flex items-center gap-2 shrink-0 text-[11px] text-[var(--chat-meta-color)] tabular-nums">
													<span>{formatElapsed(log.elapsedMs)}</span>
													<span aria-hidden="true">·</span>
													<span>{formatLocalTime(log.at)}</span>
												</div>
											</div>
											<p class="m-0 text-xs text-[var(--deep-text)]/85 break-words leading-relaxed">
												{log.summary}
											</p>
										</li>
									{/each}
								</ul>
							{/if}
						{:else if runtimeSubTab === "tracks"}
							{#if requestedTracks.length === 0}
								<div class="rounded-xl bg-(--btn-regular-bg)/70 py-10 text-center text-xs text-[var(--chat-meta-color)]">
									暂无 AI 点歌历史记录
								</div>
							{:else}
								<div class="space-y-1.5">
									{#each requestedTracks as item, idx (item.logId ? `ai-log-${item.logId}` : `ai-track-${idx}-${item.track.id}-${item.requestedAt}`)}
										<div class="flex items-center gap-2.5 rounded-xl border border-black/5 bg-(--btn-regular-bg) p-2.5 dark:border-white/10">
											<span class="w-5 text-center text-[10px] font-semibold text-[var(--chat-meta-color)] tabular-nums shrink-0">
												{idx + 1}
											</span>
											<div class="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 flex items-center justify-center">
												{#if item.track.cover}
													<img src={item.track.cover} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" />
												{:else}
													<span class="text-xs text-(--primary)">♪</span>
												{/if}
											</div>
											<div class="min-w-0 flex-1">
												<div class="text-xs font-semibold text-[var(--deep-text)] truncate">
													{item.track.title}
												</div>
												<div class="text-[11px] text-[var(--chat-meta-color)] truncate mt-0.5 tabular-nums">
													{item.track.artist}
													{#if item.requestedAt}
														· {formatMessageTime(item.requestedAt)}
													{/if}
													{#if item.requestCount > 1}
														· 点过 {item.requestCount} 次
													{/if}
												</div>
											</div>
											{#if onEnqueueTrack}
												<button
													type="button"
													class="chat-detail-row-action shrink-0"
													onclick={(event) => onEnqueueTrack(item.track, event.currentTarget)}
												>
													+ 点歌
												</button>
											{/if}
										</div>
									{/each}
								</div>
							{/if}
						{:else if runtimeSubTab === "breakdown"}
							{#if !dashboard.runtime.quota.breakdown || dashboard.runtime.quota.breakdown.length === 0}
								<div class="rounded-xl bg-(--btn-regular-bg)/70 py-10 text-center text-xs text-[var(--chat-meta-color)]">
									今日暂无模型调用明细
								</div>
							{:else}
								<div class="rounded-xl border border-black/5 bg-(--btn-regular-bg) divide-y divide-(--chat-divider-color)/60 dark:border-white/10">
									{#each dashboard.runtime.quota.breakdown as item (item.source + ":" + item.operation)}
										<div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
											<span class="text-xs font-medium text-[var(--deep-text)]">
												{formatBreakdownOperation(item.source, item.operation)}
											</span>
											<span class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
												{formatCount(item.invocations)} 次任务 · {formatCount(item.apiRequests)} 次 API · {formatCount(item.inputTokens)} / {formatCount(item.outputTokens)} tokens
											</span>
										</div>
									{/each}
								</div>
							{/if}
						{:else if runtimeSubTab === "messages"}
							{#if recentMessages.length === 0}
								<div class="rounded-xl bg-(--btn-regular-bg)/70 py-10 text-center text-xs text-[var(--chat-meta-color)]">
									暂无茶室发言记录
								</div>
							{:else}
								<div class="space-y-2">
									{#each recentMessages as msg (msg.msgUid)}
										<div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-(--btn-regular-bg)/75 hover:bg-(--btn-regular-bg) transition-colors">
											<div class="min-w-0 flex-1 space-y-1">
												<div class="text-[13px] leading-relaxed text-[var(--deep-text)] break-words line-clamp-3">
													{formatMessageSummary(msg)}
												</div>
												<div class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
													{formatMessageTime(msg.createdAt)}
												</div>
											</div>
											{#if onJumpToMessage}
												<button
													type="button"
													class="chat-detail-row-action"
													onclick={() => onJumpToMessage?.(msg.msgUid)}
												>
													定位 ↑
												</button>
											{/if}
										</div>
									{/each}
								</div>
							{/if}
						{/if}

						<!-- 维护与审计 -->
						<section class="rounded-xl border border-black/5 bg-(--btn-regular-bg) p-3.5 space-y-3 dark:border-white/10">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<div>
									<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">会话历史与缓存清理</h4>
									<p class="m-0 mt-0.5 text-[11px] text-[var(--chat-meta-color)]">仅清理 AI 记忆缓存或已完成任务记录；保留设置与额度统计，不删除聊天室公开消息。</p>
								</div>
								<div class="flex flex-wrap items-center gap-2">
									{#if clearHistoryConfirm}
										<button
											type="button"
											class="text-xs font-medium text-[var(--chat-meta-color)] hover:text-[var(--deep-text)] bg-transparent border-none cursor-pointer px-2 py-1"
											onclick={() => (clearHistoryConfirm = null)}
										>
											取消
										</button>
										<button
											type="button"
											class="rounded-lg border border-red-500/40 bg-red-500/12 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 cursor-pointer disabled:opacity-50"
											disabled={busyAction !== null}
											onclick={() => clearHistoryConfirm && void runClearHistory(clearHistoryConfirm)}
										>
											{busyAction === "clear"
												? "清理中…"
												: clearHistoryConfirm === "tasks_and_cache"
													? "确认清空历史任务与缓存"
													: "确认仅清材料缓存"}
										</button>
									{:else}
										<button
											type="button"
											class={secondaryButtonClass}
											disabled={busyAction !== null}
											onclick={() => void runClearHistory("cache_only")}
										>
											仅清材料缓存
										</button>
										<button
											type="button"
											class={secondaryButtonClass}
											disabled={busyAction !== null}
											onclick={() => void runClearHistory("tasks_and_cache")}
										>
											清空历史会话与缓存
										</button>
									{/if}
								</div>
							</div>

							{#if dashboard.audit && dashboard.audit.length > 0}
								<details class="pt-2.5 border-t border-(--chat-divider-color)/60">
									<summary class="cursor-pointer text-xs font-medium text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]">
										最近配置变更记录（{dashboard.audit.length}）
									</summary>
									<ul class="m-0 mt-2 list-none space-y-1.5 p-0 text-[11px]">
										{#each dashboard.audit as entry (entry.revision + ":" + entry.at)}
											<li class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/3 dark:bg-white/5 px-2.5 py-1.5">
												<span class="font-medium text-[var(--deep-text)]">
													v{entry.revision} · {entry.action === "restore" ? "恢复上一版" : "保存配置"}
													{#if entry.changedFields.length > 0}
														<span class="font-normal text-[var(--chat-meta-color)]">（{entry.changedFields.join(", ")}）</span>
													{/if}
												</span>
												<span class="text-[var(--chat-meta-color)] tabular-nums">{formatLocalTime(entry.at)}</span>
											</li>
										{/each}
									</ul>
								</details>
							{/if}
						</section>
					</div>
				{/if}
			</div>

			<!-- 底部常驻保存条（仅在编辑类 Tab 显示） -->
			{#if dashboardPending && (activeTab === "persona" || activeTab === "behavior")}
				<footer class="chat-admin-sticky-footer" aria-hidden="true">
					<div class="h-4 w-20 rounded bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
					<div class="flex gap-2">
						<div class="h-8 w-20 rounded-lg bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
						<div class="h-8 w-20 rounded-lg bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></div>
					</div>
				</footer>
			{:else if dashboard && settingsDraft && (activeTab === "persona" || activeTab === "behavior")}
				<footer class="chat-admin-sticky-footer">
					<div class="flex items-center gap-2 min-w-0 text-xs text-[var(--chat-meta-color)]">
						<span class="font-mono tabular-nums">v{dashboard.configuration.revision}</span>
						{#if draftIsDirty}
							<span class="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
								<span class="size-1.5 rounded-full bg-amber-500"></span>
								<span>有未保存更改</span>
							</span>
						{:else}
							<span>已保存</span>
						{/if}
					</div>

					<div class="flex items-center gap-2 shrink-0">
						{#if restoreConfirm}
							<button
								type="button"
								class="text-xs font-medium text-[var(--chat-meta-color)] hover:text-[var(--deep-text)] bg-transparent border-none cursor-pointer px-2 py-1"
								onclick={() => (restoreConfirm = false)}
							>
								取消
							</button>
							<button
								type="button"
								class="rounded-lg border border-amber-500/40 bg-amber-500/12 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 cursor-pointer disabled:opacity-50"
								disabled={busyAction !== null || dashboardLoading || avatarUploadBusy}
								onclick={restoreSettings}
							>
								{busyAction === "restore" ? "恢复中…" : "确认恢复上一版"}
							</button>
						{:else}
							<button
								type="button"
								class={secondaryButtonClass}
								disabled={busyAction !== null || dashboardLoading || avatarUploadBusy}
								onclick={restoreSettings}
							>
								恢复上一版
							</button>
						{/if}

						<button
							type="button"
							class={actionButtonClass}
							disabled={(!draftIsDirty && !['failed', 'pending'].includes(dashboard.configuration.profileSync.state)) || busyAction !== null || dashboardLoading || avatarUploadBusy}
							onclick={saveSettings}
						>
							{busyAction === "save"
								? "保存中…"
								: draftIsDirty
									? "保存设置"
									: ['failed', 'pending'].includes(dashboard.configuration.profileSync.state)
										? "重试资料同步"
										: "保存设置"}
						</button>
					</div>
				</footer>
			{/if}
		</div>
	</div>

	{#if open && statusDropdownOpen && settingsDraft}
		{@const activeAiStatus = (settingsDraft.profile.status ?? "").trim()}
		<div
			bind:this={statusMenuEl}
			data-chat-floating
			data-no-sheet-drag
			use:positionChatFloating={{
				reference: statusTriggerEl,
				placement: "bottom-start",
				strategy: "fixed",
				gap: 6,
				fitViewport: true,
				forceOpen: true,
			}}
			class="chat-status-dropdown"
			role="dialog"
			aria-label="设置 AI 在线状态"
		>
			<div class="p-3 space-y-2.5">
				<form class="space-y-1.5" onsubmit={applyCustomAiStatus}>
					<div class="flex items-center justify-between gap-2">
						<label for={aiStatusInputId} class="text-xs font-medium text-[var(--chat-meta-color)]">
							自定义状态
						</label>
						{#if activeAiStatus}
							<button
								type="button"
								class="chat-dialog-inline-action text-xs font-medium text-(--primary) bg-transparent border-none cursor-pointer p-0 hover:underline"
								onclick={() => {
									if (settingsDraft) settingsDraft.profile.status = "";
									statusDropdownOpen = false;
								}}
							>
								清除状态
							</button>
						{/if}
					</div>
					<div class="flex min-w-0 items-center gap-1.5">
						<input
							id={aiStatusInputId}
							type="text"
							class="chat-auth-input chat-profile-inline-input min-w-0 flex-1"
							bind:value={customStatusInput}
							placeholder="输入 AI 当前状态…"
							aria-describedby={aiStatusInputId + "-length"}
							aria-invalid={aiStatusLength > MAX_CHAT_STATUS_CHARACTERS || !aiStatusFitsMatrix}
							oncompositionstart={() => (composingStatus = true)}
							oncompositionend={() => (composingStatus = false)}
							onkeydown={(event) => {
								if (event.key === "Enter" && (event.isComposing || composingStatus)) event.preventDefault();
							}}
						/>
						<button
							type="submit"
							class="chat-send-btn h-8! px-3.5! rounded-lg! text-xs! font-medium shrink-0 disabled:cursor-default disabled:opacity-50"
							disabled={!canApplyAiStatus}
						>
							应用
						</button>
					</div>
					<p id={aiStatusInputId + "-length"} class="m-0 text-[11px] text-[var(--chat-meta-color)] tabular-nums">
						{aiStatusLength} / {MAX_CHAT_STATUS_CHARACTERS}
						{#if aiStatusLength > MAX_CHAT_STATUS_CHARACTERS}
							· 最多 {MAX_CHAT_STATUS_CHARACTERS} 个字符
						{:else if !aiStatusFitsMatrix}
							· 复杂表情占用空间较多，请缩短状态
						{/if}
					</p>
				</form>

				<div class="space-y-1.5">
					<div class="text-xs font-medium text-[var(--chat-meta-color)]">预设状态</div>
					<div class="chat-profile-status-chips custom-scrollbar">
						{#each CHAT_STATUS_PRESETS as preset (preset)}
							<button
								type="button"
								class="chat-profile-status-chip {activeAiStatus === preset ? 'is-selected' : ''}"
								aria-pressed={activeAiStatus === preset}
								onclick={() => selectAiStatus(preset)}
							>
								{preset}
							</button>
						{/each}
					</div>
				</div>
			</div>
		</div>
	{/if}

	<ChatAvatarCropModal
		open={open && avatarPickerOpen}
		currentAvatar={previewAvatarUrl}
		userName={resolvedBotName}
		{chatServerUrl}
		auth={avatarUploadAuth}
		topPriority={true}
		allowUrlInput={false}
		onApplyAvatar={(url) => void handleAvatarUploaded(url)}
		onResetDefault={clearAvatarDraft}
		onClose={() => {
			avatarPickerOpen = false;
			avatarPickerScope = null;
		}}
	/>
{/if}
