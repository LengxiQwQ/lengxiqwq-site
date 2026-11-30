<script lang="ts">
import {
	AiAssistantAdminApiError,
	cancelAiAssistantTask,
	convertAiAssistantAvatarToMxc,
	getAiAssistantDashboard,
	getAiAssistantIdentity,
	isUploadedChatAvatarUrl,
	previewAiAssistant,
	restoreAiAssistantSettings,
	saveAiAssistantSettings,
} from "./aiAssistantAdminClient";
import type {
	AiAssistantAdminDashboard,
	AiAssistantAdminTaskSummary,
	AiAssistantPreviewResponse,
	AiAssistantSettings,
} from "./aiAssistantAdminTypes";
import ChatAvatar from "./ChatAvatar.svelte";
import ChatAvatarCropModal from "./ChatAvatarCropModal.svelte";
import { mxcToHttp } from "./chatReactions";
import { readStoredWalineToken } from "./services/auth";

interface Props {
	open: boolean;
	isAdmin: boolean;
	chatServerUrl: string;
	walineToken?: string;
	userKey: string;
	matrixId?: string | null;
	displayName?: string;
}

let {
	open,
	isAdmin,
	chatServerUrl,
	walineToken = "",
	userKey,
	matrixId = null,
	displayName = "",
}: Props = $props();

let identityVerified = $state(false);
let matchedBotId = $state("");
let dashboard = $state<AiAssistantAdminDashboard | null>(null);
let dashboardLoading = $state(false);
let dashboardError = $state("");
let actionError = $state("");
let actionNotice = $state("");
let conflict = $state(false);
let busyAction = $state<"save" | "restore" | "reload" | null>(null);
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
let scopeVersion = 0;
let scopeController: AbortController | null = null;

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
			nickname: draft.profile.nickname.trim(),
			avatarUrl: draft.profile.avatarUrl.trim(),
		},
		aliases: parseLines(aliasesText),
		persona: { ...draft.persona },
		behavior: {
			...draft.behavior,
			siteChatEnabled: draft.behavior.siteChatEnabled !== false,
			dmEnabled: draft.behavior.dmEnabled !== false,
			commentAutoReplyEnabled: draft.behavior.commentAutoReplyEnabled === true,
			allowedUsers: parseLines(allowedUsersText),
			roomIds: parseLines(roomIdsText),
		},
	};
}

function setDraftFromDashboard(next: AiAssistantAdminDashboard) {
	avatarUploadNotice = "";
	avatarUploadError = "";
	const settings = structuredClone(next.configuration.settings);
	settings.behavior.siteChatEnabled =
		settings.behavior.siteChatEnabled !== false;
	settings.behavior.dmEnabled = settings.behavior.dmEnabled !== false;
	settings.behavior.commentAutoReplyEnabled =
		settings.behavior.commentAutoReplyEnabled === true;
	settingsDraft = settings;
	aliasesText = settings.aliases.join("\n");
	allowedUsersText = settings.behavior.allowedUsers.join("\n");
	roomIdsText = settings.behavior.roomIds.join("\n");
	savedSettingsJson = JSON.stringify(settings);
}

function matchesCurrentSeed(
	botId: string,
	currentUserKey: string,
	currentMatrixId: string | null,
): boolean {
	const rawUserKey = currentUserKey.trim();
	// A relayed visitor is a separate profile even when its transport uses the bot account.
	if (rawUserKey.startsWith("matrix:") && rawUserKey.includes("#"))
		return false;
	const parsedMatrixId = rawUserKey.startsWith("matrix:")
		? rawUserKey.slice("matrix:".length)
		: rawUserKey.startsWith("@")
			? rawUserKey
			: "";
	const candidates = [
		rawUserKey,
		currentMatrixId?.trim() ?? "",
		parsedMatrixId,
	];
	return candidates.some(
		(candidate) => Boolean(candidate) && candidate === botId,
	);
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
}

$effect(() => {
	const targetUserKey = userKey;
	const targetMatrixId = matrixId;
	const hasMatrixIdentifier =
		targetUserKey.trim().startsWith("matrix:") ||
		targetUserKey.trim().startsWith("@") ||
		Boolean(targetMatrixId?.trim());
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
			const identity = await getAiAssistantIdentity(
				serverUrl,
				token,
				controller.signal,
			);
			if (scopeVersion !== version || controller.signal.aborted) return;
			if (
				!identity.available ||
				!identity.botId ||
				!matchesCurrentSeed(identity.botId, targetUserKey, targetMatrixId)
			) {
				return;
			}

			identityVerified = true;
			matchedBotId = identity.botId;
			dashboardLoading = true;
			try {
				const next = await getAiAssistantDashboard(
					serverUrl,
					token,
					identity.botId,
					controller.signal,
				);
				if (scopeVersion !== version || controller.signal.aborted) return;
				if (next.botId !== identity.botId) {
					throw new Error("管理服务返回的账号与当前资料不一致。 ");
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
			// 身份无法精确确认时保持隐藏，不尝试加载管理数据。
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
	const behavior = settings.behavior;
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

async function handleAvatarUploaded(avatarUrl: string) {
	avatarPickerOpen = false;
	const pendingScope = avatarPickerScope;
	if (!pendingScope || !settingsDraft) return;
	const scope = {
		version: pendingScope.version,
		targetBotId: pendingScope.targetBotId,
	};
	const signal = getActiveSignal();
	if (!isCurrentAction(scope) || !signal) return;
	if (!isUploadedChatAvatarUrl(avatarUrl, chatServerUrl)) {
		avatarUploadError = "请从本地选择图片并上传；不支持外部图片链接。";
		avatarPickerScope = null;
		return;
	}

	avatarUploadBusy = true;
	avatarUploadError = "";
	avatarUploadNotice = "正在将图片转换为 Matrix 头像…";
	try {
		const mxcUrl = await convertAiAssistantAvatarToMxc(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			avatarUrl,
			signal,
		);
		if (!isCurrentAction(scope)) return;
		settingsDraft.profile.avatarUrl = mxcUrl;
		avatarUploadNotice = "头像已更新到未保存草稿；保存设置后才会同步。";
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
	avatarUploadNotice = "头像已从草稿中清除；保存设置后才会同步。";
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
		actionNotice = "设置已保存。资料同步状态以服务端返回为准。";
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
		const res = await cancelAiAssistantTask(
			chatServerUrl,
			walineToken.trim() || readStoredWalineToken(),
			scope.targetBotId,
			task.id,
			scope.signal,
		);
		if (!isCurrentAction(scope)) return;
		taskNotice = res.mayHaveProviderCompute
			? "已取消任务；取消前已发起模型请求，供应商侧可能仍有额度消耗。"
			: "已取消任务（取消前未发起模型请求），状态会在刷新后更新。";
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

function formatUtc(value: string | null | undefined): string {
	if (!value) return "未知";
	const date = new Date(value);
	if (!Number.isFinite(date.getTime())) return "时间格式无效";
	const text = new Intl.DateTimeFormat("zh-CN", {
		timeZone: "UTC",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	}).format(date);
	return `${text} UTC`;
}

function formatCount(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) {
		return "未知";
	}
	return new Intl.NumberFormat("zh-CN").format(value);
}

function formatMetric(metric: {
	used: number | null;
	limit: number | null;
	remaining: number | null;
	percent: number | null;
}): string {
	const percentage = metric.percent === null ? "" : `（${metric.percent}%）`;
	return (
		formatCount(metric.used) +
		" / " +
		formatCount(metric.limit) +
		"，剩余 " +
		formatCount(metric.remaining) +
		percentage
	);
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

function formatElapsed(value: number): string {
	if (!Number.isFinite(value) || value < 0) return "未知";
	if (value < 1000) return `${value} 毫秒`;
	return `${(value / 1000).toFixed(1)} 秒`;
}

function formatPhase(value: string): string {
	const labels: Record<string, string> = {
		checking_access: "校验访问权限",
		reading_materials: "读取材料",
		preparing_prompt: "整理上下文",
		calling_model: "等待模型回答",
		summarizing_chunks: "分段整理材料",
		waiting_for_provider: "等待模型服务限流恢复",
		queued: "排队中",
	};
	return labels[value] ?? "处理中";
}

function formatTaskError(value: string): string {
	const labels: Record<string, string> = {
		provider_input_limit: "本次输入超过模型上限",
		provider_rate_limit: "模型服务短时限流",
		provider_daily_limit: "供应商明确返回每日额度已满",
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
	return labels[value] ?? "任务未完成，请查看运行状态后重试";
}

function profileSyncLabel(
	state: AiAssistantAdminDashboard["configuration"]["profileSync"]["state"],
): string {
	const labels = {
		synced: "已同步",
		pending: "同步中",
		failed: "同步失败",
		unknown: "状态未知",
	} as const;
	return labels[state];
}

function deploymentModeLabel(mode: "cloud_api" | "self_hosted"): string {
	return mode === "cloud_api" ? "云端 API" : "自托管";
}

function serviceStatusLabel(
	runtime: AiAssistantAdminDashboard["runtime"],
	tasks: AiAssistantAdminDashboard["tasks"],
): string {
	if (!runtime.healthy) return "异常";
	if (runtime.paused) return "已暂停";
	if (
		tasks.some(
			(item) =>
				item.status === "running" && item.phase === "waiting_for_provider",
		)
	) {
		return "等待限流";
	}
	if (runtime.queue.running > 0) return "处理任务中";
	return "可用";
}

function quotaSourceLabel(source: "provider" | "local" | "unknown"): string {
	if (source === "provider") return "响应头与本站记录";
	if (source === "local") return "本地统计";
	return "未知";
}

function taskCanCancel(task: AiAssistantAdminTaskSummary): boolean {
	return task.status === "queued" || task.status === "running";
}

function formatBreakdownOperation(source: string, operation: string): string {
	const labels: Record<string, string> = {
		chat: "闲聊问答",
		summarize_chat: "聊天总结",
		summarize_article: "文章总结",
		summarize_latest_article: "最新文章总结",
		preview: "试聊预览",
		smoke: "连通测试",
	};
	const opLabel = labels[operation] ?? operation;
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

function formatDeliveryStatus(
	status: AiAssistantAdminTaskSummary["deliveryStatus"],
): string {
	if (status === "pending") return "待投递到 Matrix";
	if (status === "delivered") return "已投递到 Matrix";
	return "";
}

const fieldClass =
	"w-full min-w-0 rounded-lg border border-black/10 bg-(--card-bg) px-2.5 py-2 text-xs text-[var(--deep-text)] placeholder:text-[var(--chat-meta-color)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/50 disabled:opacity-60 dark:border-white/10";
const actionButtonClass =
	"chat-send-btn min-h-8 rounded-lg! px-3! py-1.5! text-xs! font-medium transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/60 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
	"chat-btn-ghost min-h-8 rounded-lg border border-black/10 bg-black/3 px-3 py-1.5 text-xs font-medium text-[var(--deep-text)] transition-colors hover:bg-black/6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10";
</script>

{#if isAdmin && identityVerified && matchedBotId}
	<section
		class="rounded-xl border border-amber-500/25 bg-(--btn-regular-bg) p-3.5 sm:p-4 space-y-3.5"
		aria-label="AI 助手站长管理"
		style="--chat-meta-color: color-mix(in oklab, var(--deep-text) 82%, var(--card-bg));"
	>
		<header class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				<h3 class="m-0 text-sm font-bold text-[var(--deep-text)]">站长管理</h3>
				<p class="m-0 mt-1 text-[11px] leading-relaxed text-[var(--chat-meta-color)] break-all">
					{displayName || matchedBotId} · {matchedBotId}
				</p>
				{#if dashboard?.configuration.settings.profile.bio.trim()}
					<p class="m-0 mt-1 text-[11px] leading-relaxed text-[var(--chat-meta-color)] break-words">
						{dashboard.configuration.settings.profile.bio.trim()}
					</p>
				{/if}
			</div>
			<button
				type="button"
				class={secondaryButtonClass + " shrink-0"}
				disabled={dashboardLoading || busyAction !== null}
				onclick={() => refreshDashboard()}
			>
				{dashboardLoading && dashboard ? "刷新中…" : "刷新数据"}
			</button>
		</header>

		{#if dashboardError && !dashboard}
			<div class="rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-300" role="alert">
				<p class="m-0 leading-relaxed">{dashboardError}</p>
				<button
					type="button"
					class={secondaryButtonClass + " mt-2"}
					disabled={dashboardLoading}
					onclick={() => refreshDashboard()}
				>
					{dashboardLoading ? "正在重试…" : "重试加载"}
				</button>
			</div>
		{:else if dashboardLoading && !dashboard}
			<div class="space-y-3" aria-busy="true" aria-label="正在加载 AI 管理数据">
				<div class="h-9 rounded-lg bg-black/5 animate-pulse dark:bg-white/5"></div>
				<div class="h-24 rounded-lg bg-black/5 animate-pulse dark:bg-white/5"></div>
				<div class="h-16 rounded-lg bg-black/5 animate-pulse dark:bg-white/5"></div>
			</div>
		{:else if dashboard}
			{#if dashboardLoading}
				<p class="m-0 text-[11px] text-[var(--chat-meta-color)]" role="status">正在刷新管理数据…</p>
			{/if}

			{#if actionError}
				<div class="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-red-700 dark:text-red-300" role="alert">
					<p class="m-0 leading-relaxed">{actionError}</p>
					{#if conflict}
						<button
							type="button"
							class="mt-2 text-xs font-semibold underline underline-offset-2"
							disabled={busyAction !== null}
							onclick={() => refreshDashboard()}
						>
							加载最新配置
						</button>
					{/if}
				</div>
			{/if}
			{#if actionNotice}
				<p class="m-0 rounded-lg bg-emerald-500/8 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300" role="status">
					{actionNotice}
				</p>
			{/if}

			<section class="border-t border-[var(--chat-divider-color)]/70 pt-3 space-y-2">
				<div class="flex items-center justify-between gap-2">
					<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">运行信息 <span class="font-normal text-[var(--chat-meta-color)]">（只读）</span></h4>
					<span class="text-[10px] text-[var(--chat-meta-color)]">观测于 {formatUtc(dashboard.runtime.observedAt)}</span>
				</div>
				<dl class="m-0 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
					<div class="min-w-0"><dt class="text-[var(--chat-meta-color)]">模型</dt><dd class="m-0 mt-0.5 break-words text-[var(--deep-text)]">{dashboard.runtime.provider} · {dashboard.runtime.modelId}</dd></div>
					<div><dt class="text-[var(--chat-meta-color)]">部署方式</dt><dd class="m-0 mt-0.5 text-[var(--deep-text)]">{deploymentModeLabel(dashboard.runtime.deploymentMode)}</dd></div>
					<div><dt class="text-[var(--chat-meta-color)]">AI 服务状态 <span class="font-normal">（独立于 Matrix 在线状态）</span></dt><dd class="m-0 mt-0.5 text-[var(--deep-text)]">{serviceStatusLabel(dashboard.runtime, dashboard.tasks)} · {dashboard.runtime.synced ? "已同步" : "未同步"}</dd></div>
					<div><dt class="text-[var(--chat-meta-color)]">队列</dt><dd class="m-0 mt-0.5 text-[var(--deep-text)]">排队 {formatCount(dashboard.runtime.queue.queued)} · 运行 {formatCount(dashboard.runtime.queue.running)}</dd></div>
					<div class="sm:col-span-2"><dt class="text-[var(--chat-meta-color)]">能力</dt><dd class="m-0 mt-0.5 break-words text-[var(--deep-text)]">{[
						dashboard.runtime.capabilities.chat ? "聊天" : "聊天关闭",
						dashboard.runtime.capabilities.chatSummary ? "聊天总结" : "聊天总结关闭",
						dashboard.runtime.capabilities.memberLookup ? "成员查询" : "成员查询关闭",
						dashboard.runtime.capabilities.articles ? "文章查询" : "文章查询关闭",
						dashboard.runtime.capabilities.siteChat === true
							? "站内闲聊"
							: dashboard.runtime.capabilities.siteChat === false
								? "站内闲聊关闭"
								: "",
						dashboard.runtime.capabilities.dm === true
							? "非加密私聊"
							: dashboard.runtime.capabilities.dm === false
								? "非加密私聊关闭"
								: "",
						dashboard.runtime.capabilities.commentAutoReply === true
							? "评论自动回复"
							: dashboard.runtime.capabilities.commentAutoReply === false
								? "评论自动回复关闭"
								: "",
					]
						.filter(Boolean)
						.join(" · ")}</dd></div>
					<div class="sm:col-span-2"><dt class="text-[var(--chat-meta-color)]">线程上下文</dt><dd class="m-0 mt-0.5 break-words text-[var(--deep-text)]">{dashboard.runtime.context.historyTurns} 轮 · {formatCount(dashboard.runtime.context.historyCharacters)} 字符 · 最多 {formatCount(dashboard.runtime.context.maxOutputTokens)} tokens</dd></div>
				</dl>
				<div class="border-t border-[var(--chat-divider-color)]/70 pt-2">
					<div class="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
						<span class="font-semibold text-[var(--deep-text)]">额度与用量 · {quotaSourceLabel(dashboard.runtime.quota.source)}</span>
						<span class="text-[10px] text-[var(--chat-meta-color)]">观测于 {formatUtc(dashboard.runtime.quota.observedAt)}</span>
					</div>
					<p class="m-0 mt-1 text-[10px] leading-relaxed text-[var(--chat-meta-color)]">
						{#if dashboard.runtime.quota.source === "unknown"}
							服务商额度未知，未返回的数值按未知显示。
						{:else if dashboard.runtime.quota.source === "local"}
							这是本地观察统计，不代表服务商账户的余额或剩余额度。
						{:else}
							每日 token 是本站已记录的部分用量；每日请求和每分钟 token 有可靠响应头时采用供应商观测值。
						{/if}
					</p>
					<div class="mt-2 grid grid-cols-1 gap-1.5 text-[10px] sm:grid-cols-2">
						<p class="m-0 break-words"><span class="text-[var(--chat-meta-color)]">每日 tokens（本站记录）：</span><span class="text-[var(--deep-text)]">{formatMetric(dashboard.runtime.quota.dailyTokens)}</span></p>
						<p class="m-0 break-words"><span class="text-[var(--chat-meta-color)]">每日请求：</span><span class="text-[var(--deep-text)]">{formatMetric(dashboard.runtime.quota.dailyRequests)}</span></p>
						<p class="m-0 break-words"><span class="text-[var(--chat-meta-color)]">每分钟 tokens：</span><span class="text-[var(--deep-text)]">{formatMetric(dashboard.runtime.quota.minuteTokens)}</span></p>
						{#if dashboard.runtime.quota.minuteRequests}
							<p class="m-0 break-words"><span class="text-[var(--chat-meta-color)]">每分钟请求（本站记录）：</span><span class="text-[var(--deep-text)]">{formatMetric(dashboard.runtime.quota.minuteRequests)}</span></p>
						{/if}
						<p class="m-0 break-words"><span class="text-[var(--chat-meta-color)]">输入 / 输出 tokens 每分钟：</span><span class="text-[var(--deep-text)]">{formatCount(dashboard.runtime.quota.inputTokensPerMinute)} / {formatCount(dashboard.runtime.quota.outputTokensPerMinute)}</span></p>
					</div>
					<p class="m-0 mt-2 break-words text-[10px] text-[var(--chat-meta-color)]">
						统计周期（UTC）：{formatUtc(dashboard.runtime.quota.periodStart)} — {formatUtc(dashboard.runtime.quota.periodEnd)} · {dashboard.runtime.quota.complete ? "完整" : "部分"}
					</p>
					{#if dashboard.runtime.quota.breakdown && dashboard.runtime.quota.breakdown.length > 0}
						<div class="mt-2 rounded-lg border border-black/5 bg-black/3 p-2 dark:border-white/10 dark:bg-white/5">
							<p class="m-0 text-[10px] font-semibold text-[var(--deep-text)]">今日按操作分类（实际模型 API 调用次数，非聊天条数）</p>
							<ul class="m-0 mt-1 list-none space-y-0.5 p-0 text-[10px] text-[var(--chat-meta-color)]">
								{#each dashboard.runtime.quota.breakdown as item (item.source + ":" + item.operation)}
									<li class="flex flex-wrap items-center justify-between gap-2">
										<span class="text-[var(--deep-text)]">{formatBreakdownOperation(item.source, item.operation)}</span>
										<span>{formatCount(item.invocations)} 次任务 · {formatCount(item.apiRequests)} 次 API · {formatCount(item.inputTokens)} / {formatCount(item.outputTokens)} tokens</span>
									</li>
								{/each}
							</ul>
						</div>
					{/if}
					{#if dashboard.runtime.quota.warnings.length > 0}
						<ul class="m-0 mt-1.5 list-disc space-y-0.5 pl-4 text-[10px] text-amber-700 dark:text-amber-300">
							{#each dashboard.runtime.quota.warnings as warning, index (index)}
								<li class="break-words">{warning}</li>
							{/each}
						</ul>
					{/if}
				</div>
			</section>

			<details class="border-t border-[var(--chat-divider-color)]/70 pt-3">
				<summary class="cursor-pointer text-xs font-semibold text-[var(--deep-text)] focus-visible:outline-2 focus-visible:outline-(--primary) rounded-sm">编辑资料、人设与行为</summary>
				<div class="mt-3 space-y-3">
<section class="border-t border-[var(--chat-divider-color)]/70 pt-3 space-y-2">
				<div class="flex items-center justify-between gap-2">
					<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">资料与人设</h4>
					<span class="text-[10px] text-[var(--chat-meta-color)] tabular-nums">
						版本 {dashboard.configuration.revision}
					</span>
				</div>
				{#if settingsDraft}
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
						<label class="block min-w-0 space-y-1">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">昵称</span>
							<input class={fieldClass} type="text" maxlength="80" bind:value={settingsDraft.profile.nickname} disabled={busyAction !== null} />
						</label>
						<div class="flex min-w-0 items-center gap-3 rounded-lg border border-black/5 bg-black/3 p-2.5 dark:border-white/10 dark:bg-white/5 sm:col-span-2">
							<ChatAvatar
								src={previewAvatarUrl}
								name={settingsDraft.profile.nickname || displayName || "AI 助手"}
								alt="AI 助手头像预览"
								size="md"
								ring
							/>
							<div class="min-w-0 flex-1">
								<p class="m-0 text-xs font-semibold text-[var(--deep-text)]">AI 助手头像</p>
								<p class="m-0 mt-0.5 text-[10px] leading-relaxed text-[var(--chat-meta-color)]">选择本地图片并裁剪；此处只更新草稿，保存设置后才会同步。</p>
							</div>
							<div class="flex shrink-0 flex-wrap justify-end gap-1.5">
								<button
									type="button"
									class={actionButtonClass}
									disabled={busyAction !== null || avatarUploadBusy}
									onclick={openAvatarPicker}
								>
									{avatarUploadBusy ? "转换中…" : "选择图片"}
								</button>
								{#if settingsDraft.profile.avatarUrl}
									<button
										type="button"
										class={secondaryButtonClass}
										disabled={busyAction !== null || avatarUploadBusy}
										onclick={clearAvatarDraft}
									>
										清除
									</button>
								{/if}
							</div>
						</div>
						{#if avatarUploadBusy || avatarUploadError || avatarUploadNotice}
							<p
								class="m-0 text-[11px] leading-relaxed {avatarUploadError ? 'text-red-700 dark:text-red-300' : 'text-[var(--chat-meta-color)]'}"
								role={avatarUploadError ? "alert" : "status"}
							>
								{avatarUploadError || avatarUploadNotice}
							</p>
						{/if}
						<details class="sm:col-span-2 rounded-lg border border-black/5 dark:border-white/10">
							<summary class="cursor-pointer px-2.5 py-2 text-[10px] font-medium text-[var(--chat-meta-color)] focus-visible:outline-2 focus-visible:outline-(--primary)">
								Matrix 头像 MXC（只读）
							</summary>
							<code class="block break-all border-t border-[var(--chat-divider-color)]/70 px-2.5 py-2 text-[10px] text-[var(--chat-meta-color)]">{settingsDraft.profile.avatarUrl || "未设置"}</code>
						</details>
						<label class="block min-w-0 space-y-1 sm:col-span-2">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">服务简介 <span class="font-normal">（最多 1000 字；不代表 Matrix 官方个人简介）</span></span>
							<textarea class={fieldClass + " min-h-16 resize-y"} maxlength="1000" bind:value={settingsDraft.profile.bio} disabled={busyAction !== null}></textarea>
						</label>
						<label class="block min-w-0 space-y-1 sm:col-span-2">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">称呼别名 <span class="font-normal">（每行一个，最多 10 个）</span></span>
							<textarea class={fieldClass + " min-h-16 resize-y"} bind:value={aliasesText} disabled={busyAction !== null}></textarea>
						</label>
						<label class="block min-w-0 space-y-1 sm:col-span-2">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">人设说明 <span class="font-normal">（最多 6000 字）</span></span>
							<textarea class={fieldClass + " min-h-28 resize-y"} maxlength="6000" bind:value={settingsDraft.persona.instructions} disabled={busyAction !== null}></textarea>
						</label>
						<label class="block min-w-0 space-y-1">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">回答长度风格</span>
							<select class={fieldClass} bind:value={settingsDraft.persona.responseStyle} disabled={busyAction !== null}>
								<option value="concise">简洁</option>
								<option value="balanced">均衡</option>
								<option value="detailed">详细</option>
							</select>
						</label>
						<label class="block min-w-0 space-y-1">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">活泼程度</span>
							<select class={fieldClass} bind:value={settingsDraft.persona.playfulness} disabled={busyAction !== null}>
								<option value="low">克制</option>
								<option value="normal">适中</option>
								<option value="high">活泼</option>
							</select>
						</label>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.persona.emoticons} disabled={busyAction !== null} />
							<span>允许使用颜文字</span>
						</label>
					</div>
				{:else}
					<p class="m-0 text-xs text-[var(--chat-meta-color)]">正在准备配置表单…</p>
				{/if}
			</section>

			<section class="border-t border-[var(--chat-divider-color)]/70 pt-3 space-y-2">
				<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">行为与访问范围</h4>
				{#if settingsDraft}
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
						<label class="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-2 text-xs text-[var(--deep-text)] sm:col-span-2">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.paused} disabled={busyAction !== null} />
							<span>暂停接收新任务</span>
						</label>
						<p class="m-0 text-[11px] leading-relaxed text-[var(--chat-meta-color)] sm:col-span-2">暂停后已接收的任务继续处理；如需中止，可在最近任务中单独取消。普通成员聊天不受影响。</p>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5 sm:col-span-2">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.allowAllMembers} disabled={busyAction !== null} />
							<span>允许所有成员使用</span>
						</label>
						<label class="block min-w-0 space-y-1 sm:col-span-2">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">允许的用户 ID <span class="font-normal">（每行一个）</span></span>
							<textarea class={fieldClass + " min-h-16 resize-y"} bind:value={allowedUsersText} disabled={busyAction !== null}></textarea>
						</label>
						<label class="block min-w-0 space-y-1 sm:col-span-2">
							<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">允许的房间 ID <span class="font-normal">（每行一个）</span></span>
							<textarea class={fieldClass + " min-h-16 resize-y"} bind:value={roomIdsText} disabled={busyAction !== null}></textarea>
						</label>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.articlesEnabled} disabled={busyAction !== null} />
							<span>启用文章查询</span>
						</label>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.chatSummaryEnabled} disabled={busyAction !== null} />
							<span>启用聊天总结</span>
						</label>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.memberLookupEnabled} disabled={busyAction !== null} />
							<span>启用成员资料查询</span>
						</label>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.siteChatEnabled} disabled={busyAction !== null} />
							<span>启用站内 #闲聊 房间</span>
						</label>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.dmEnabled} disabled={busyAction !== null} />
							<span>启用非加密 Matrix 私聊（仅允许名单）</span>
						</label>
						<label class="flex items-center gap-2 rounded-lg border border-black/5 bg-black/3 px-2.5 py-2 text-xs text-[var(--deep-text)] dark:border-white/10 dark:bg-white/5 sm:col-span-2">
							<input type="checkbox" class="accent-(--primary)" bind:checked={settingsDraft.behavior.commentAutoReplyEnabled} disabled={busyAction !== null} />
							<span>启用评论区公开自动回复（默认关闭，建议先用站长审核草稿）</span>
						</label>
					</div>

					<details class="group rounded-lg border border-black/5 dark:border-white/10">
						<summary class="cursor-pointer px-2.5 py-2 text-[11px] font-semibold text-[var(--chat-meta-color)] marker:text-(--primary) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/50">
							<span>上下文与回复上限</span>
						</summary>
						<div class="grid grid-cols-2 gap-2 border-t border-[var(--chat-divider-color)]/70 p-2.5">
							<label class="block min-w-0 space-y-1">
								<span class="text-[10px] leading-snug text-[var(--chat-meta-color)]">上下文轮数（0–10）</span>
								<input class={fieldClass} type="number" min="0" max="10" step="1" bind:value={settingsDraft.behavior.historyTurns} disabled={busyAction !== null} />
							</label>
							<label class="block min-w-0 space-y-1">
								<span class="text-[10px] leading-snug text-[var(--chat-meta-color)]">上下文字符数（0–4000）</span>
								<input class={fieldClass} type="number" min="0" max="4000" step="1" bind:value={settingsDraft.behavior.historyCharacters} disabled={busyAction !== null} />
							</label>
							<label class="block min-w-0 space-y-1">
								<span class="text-[10px] leading-snug text-[var(--chat-meta-color)]">最大输出长度（64–1024）</span>
								<input class={fieldClass} type="number" min="64" max="1024" step="1" bind:value={settingsDraft.behavior.maxOutputTokens} disabled={busyAction !== null} />
							</label>
							<label class="block min-w-0 space-y-1">
								<span class="text-[10px] leading-snug text-[var(--chat-meta-color)]">默认历史消息数（1–100）</span>
								<input class={fieldClass} type="number" min="1" max="100" step="1" bind:value={settingsDraft.behavior.defaultHistoryMessages} disabled={busyAction !== null} />
							</label>
							<label class="block min-w-0 space-y-1">
								<span class="text-[10px] leading-snug text-[var(--chat-meta-color)]">最大历史消息数（1–100）</span>
								<input class={fieldClass} type="number" min="1" max="100" step="1" bind:value={settingsDraft.behavior.maxHistoryMessages} disabled={busyAction !== null} />
							</label>
						</div>
					</details>
				{/if}
			</section>

			<section class="border-t border-[var(--chat-divider-color)]/70 pt-3 space-y-2">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex min-w-0 flex-wrap items-center gap-2">
						<button
							type="button"
							class={actionButtonClass}
							disabled={(!draftIsDirty && !['failed', 'pending'].includes(dashboard.configuration.profileSync.state)) || busyAction !== null || dashboardLoading || avatarUploadBusy}
							onclick={saveSettings}
						>
							{busyAction === "save" ? "保存中…" : draftIsDirty ? "保存设置" : ['failed', 'pending'].includes(dashboard.configuration.profileSync.state) ? "重试资料同步" : "设置已保存"}
						</button>
						{#if draftIsDirty}
							<span class="text-[10px] text-[var(--chat-meta-color)]">有未保存更改</span>
						{/if}
					</div>
					<button
						type="button"
						class={secondaryButtonClass}
						disabled={busyAction !== null || dashboardLoading || avatarUploadBusy}
						onclick={restoreSettings}
					>
						{busyAction === "restore" ? "恢复中…" : restoreConfirm ? "确认恢复上一版" : "恢复上一版配置"}
					</button>
				</div>
				{#if restoreConfirm}
					<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-2">
						<p class="m-0 min-w-0 flex-1 text-[10px] leading-relaxed text-[var(--chat-meta-color)]">确认后会覆盖已保存配置，并替换当前未保存草稿。</p>
						<button type="button" class="text-[10px] font-medium text-[var(--chat-accent-text)] underline underline-offset-2" onclick={() => (restoreConfirm = false)}>取消</button>
					</div>
				{/if}
				<p class="m-0 text-[10px] leading-relaxed text-[var(--chat-meta-color)]">模型与供应商信息为只读；此处不会编辑服务密钥，也不会自动启用付费服务。</p>
			</section>
				</div>
			</details>

		<ChatAvatarCropModal
			open={open && avatarPickerOpen}
			currentAvatar={previewAvatarUrl}
			userName={settingsDraft?.profile.nickname || displayName || "AI 助手"}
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

			<section class="border-t border-[var(--chat-divider-color)]/70 pt-3 space-y-2">
				<div class="flex items-center justify-between gap-2">
				<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">Matrix 昵称 / 头像同步</h4>
					<span class="text-[11px] font-semibold {dashboard.configuration.profileSync.state === 'failed' ? 'text-red-600 dark:text-red-300' : dashboard.configuration.profileSync.state === 'synced' ? 'text-emerald-700 dark:text-emerald-300' : 'text-[var(--chat-meta-color)]'}">{profileSyncLabel(dashboard.configuration.profileSync.state)}</span>
				</div>
				<p class="m-0 text-[10px] leading-relaxed text-[var(--chat-meta-color)]">配置更新时间 {formatUtc(dashboard.configuration.updatedAt)}。服务简介是本站服务字段，不修改 Matrix 官方个人简介；昵称和头像的实际同步状态以服务端返回为准。</p>
				{#if dashboard.configuration.profileSync.error}
					<p class="m-0 rounded-lg bg-red-500/5 px-2.5 py-2 text-[11px] leading-relaxed text-red-700 dark:text-red-300" role="status">{dashboard.configuration.profileSync.error}</p>
				{/if}
			</section>

			<section class="border-t border-[var(--chat-divider-color)]/70 pt-3 space-y-2">
				<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">预览草稿</h4>
				<p class="m-0 text-[10px] leading-relaxed text-[var(--chat-meta-color)]">
					预览会调用当前模型并记录测试用量，不会向 Matrix 发消息，也不会保存草稿。
				</p>
				<label class="block space-y-1">
					<span class="text-[11px] font-medium text-[var(--chat-meta-color)]">测试输入</span>
					<textarea class={fieldClass + " min-h-20 resize-y"} maxlength="6000" bind:value={previewText} placeholder="写一句要测试的话" disabled={previewBusy}></textarea>
				</label>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p class="m-0 min-w-0 flex-1 text-[10px] text-[var(--chat-meta-color)]">将使用当前表单草稿；如需长期生效，请先保存。</p>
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
					<p class="m-0 rounded-lg bg-red-500/5 px-2.5 py-2 text-xs text-red-700 dark:text-red-300" role="alert">{previewError}</p>
				{/if}
				{#if previewResult}
					<div class="rounded-lg border border-black/5 bg-black/3 p-2.5 dark:border-white/10 dark:bg-white/5" aria-live="polite">
						<div class="flex flex-wrap justify-between gap-1 text-[10px] text-[var(--chat-meta-color)]">
								<span>{previewOutdated ? "草稿已变化，以下结果对应预览时的草稿" : "当前草稿预览"} · 耗时 {formatElapsed(previewResult.elapsedMs)}</span>
							<span>输入 {formatCount(previewResult.usage.inputTokens)} / 输出 {formatCount(previewResult.usage.outputTokens)} tokens</span>
						</div>
						<p class="m-0 mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--deep-text)]">{previewResult.answer || "模型没有返回文字。"}</p>
					</div>
				{/if}
			</section>

			<section class="border-t border-[var(--chat-divider-color)]/70 pt-3 space-y-2">
				<div class="flex items-center justify-between gap-2">
					<h4 class="m-0 text-xs font-bold text-[var(--deep-text)]">最近任务</h4>
					<span class="text-[10px] text-[var(--chat-meta-color)]">{dashboard.tasks.length} 项</span>
				</div>
				{#if taskNotice}
					<p class="m-0 rounded-lg bg-emerald-500/8 px-2.5 py-2 text-[11px] text-emerald-700 dark:text-emerald-300" role="status">{taskNotice}</p>
				{/if}
				{#if dashboard.tasks.length === 0}
					<p class="m-0 py-2 text-xs text-[var(--chat-meta-color)]">暂无任务记录。</p>
				{:else}
					<ul class="m-0 list-none space-y-1.5 p-0">
						{#each dashboard.tasks as task (task.id)}
							<li class="min-w-0 rounded-lg border border-black/5 bg-black/3 p-2.5 dark:border-white/10 dark:bg-white/5">
								<div class="flex flex-wrap items-start justify-between gap-2">
									<div class="min-w-0 flex-1">
										<p class="m-0 break-words text-xs font-semibold text-[var(--deep-text)]">{task.operation || "未知操作"}</p>
										<p class="m-0 mt-0.5 break-all font-mono text-[9px] text-[var(--chat-meta-color)]">{task.id}</p>
									</div>
									<div class="flex shrink-0 items-center gap-2">
										<span class="text-[10px] font-semibold text-[var(--chat-meta-color)]">{formatTaskStatus(task.status)}</span>
										{#if taskCanCancel(task)}
											<button
												type="button"
												class="rounded-md border border-black/10 bg-transparent px-2 py-1 text-[10px] font-medium text-[var(--deep-text)] hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:hover:bg-white/10"
												disabled={Boolean(cancellingTasks[task.id])}
												onclick={() => cancelTask(task)}
											>
												{cancellingTasks[task.id] ? "提交中…" : "取消任务"}
											</button>
										{/if}
									</div>
								</div>
								<div class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[var(--chat-meta-color)]">
									{#if formatTaskSource(task.source)}<span>入口 {formatTaskSource(task.source)}</span>{/if}
									{#if formatDeliveryStatus(task.deliveryStatus)}<span>{formatDeliveryStatus(task.deliveryStatus)}</span>{/if}
									<span>创建 {formatUtc(task.createdAt)}</span>
									<span>更新 {formatUtc(task.updatedAt)}</span>
									<span>耗时 {formatElapsed(task.elapsedMs)}</span>
									{#if task.phase}<span>阶段 {formatPhase(task.phase)}</span>{/if}
									<span>输入 / 输出 {formatCount(task.usage.inputTokens)} / {formatCount(task.usage.outputTokens)} tokens</span>
								</div>
								{#if task.status === "cancelled" && task.mayHaveProviderCompute}
									<p class="m-0 mt-1 break-words text-[10px] text-amber-700 dark:text-amber-300">取消前已发起模型请求，供应商侧可能仍有计算或额度消耗。</p>
								{/if}
								{#if task.error}
									<p class="m-0 mt-1.5 break-words text-[10px] text-red-700 dark:text-red-300">{formatTaskError(task.error)}</p>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			
		{/if}
	</section>
{/if}
