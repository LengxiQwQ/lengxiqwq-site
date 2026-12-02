export interface AiAssistantSettings {
	profile: {
		nickname: string;
		avatarUrl: string;
		bio: string;
		status?: string;
	};
	aliases: string[];
	persona: {
		instructions: string;
		extraSystemInstructions?: string;
		responseStyle: "concise" | "balanced" | "detailed";
		playfulness: "low" | "normal" | "high";
		emoticons: boolean;
	};
	behavior: {
		paused: boolean;
		allowAllMembers: boolean;
		allowedUsers: string[];
		roomIds: string[];
		articlesEnabled: boolean;
		chatSummaryEnabled: boolean;
		memberLookupEnabled: boolean;
		siteChatEnabled?: boolean;
		dmEnabled?: boolean;
		commentAutoReplyEnabled?: boolean;
		streamingEnabled?: boolean;
		historySearchEnabled?: boolean;
		musicEnabled?: boolean;
		triggerMode?: "mention_only" | "mention_and_proactive";
		proactiveCooldownSeconds?: number;
		dailyWarningThresholdPercent?: number;
		minuteWarningThresholdPercent?: number;
		historyTurns: number;
		historyCharacters: number;
		maxOutputTokens: number;
		defaultHistoryMessages: number;
		maxHistoryMessages: number;
	};
}

export interface AiAssistantSettingsSnapshot {
	revision: number;
	updatedAt: string;
	settings: AiAssistantSettings;
	profileSync: {
		state: "synced" | "pending" | "failed" | "unknown";
		error: string | null;
	};
}

export interface AiAssistantUsageMetric {
	used: number | null;
	limit: number | null;
	remaining: number | null;
	percent: number | null;
}

export interface AiAssistantUsageBreakdownItem {
	source: "business" | "preview";
	operation: string;
	invocations: number;
	apiRequests: number;
	inputTokens: number | null;
	outputTokens: number | null;
}

export interface AiAssistantQuotaSnapshot {
	source: "provider" | "local" | "unknown";
	observedAt: string | null;
	periodStart: string;
	periodEnd: string;
	timeZone: "UTC";
	complete: boolean;
	dailyTokens: AiAssistantUsageMetric;
	dailyRequests: AiAssistantUsageMetric;
	minuteTokens: AiAssistantUsageMetric;
	minuteRequests?: AiAssistantUsageMetric;
	inputTokensPerMinute: number | null;
	outputTokensPerMinute: number | null;
	warnings: string[];
	breakdown?: AiAssistantUsageBreakdownItem[];
	dailyExhausted?: boolean;
}

export interface AiAssistantRuntimeSnapshot {
	botId: string;
	name: string;
	provider: string;
	modelId: string;
	deploymentMode: "cloud_api" | "self_hosted";
	observedAt: string;
	healthy: boolean;
	synced: boolean;
	paused: boolean;
	queue: {
		queued: number;
		running: number;
	};
	capabilities: {
		chat: boolean;
		chatSummary: boolean;
		memberLookup: boolean;
		articles: boolean;
		siteChat?: boolean;
		dm?: boolean;
		commentAutoReply?: boolean;
		streaming?: boolean;
		historySearch?: boolean;
		proactive?: boolean;
		music?: boolean;
	};
	context: {
		scope: "thread";
		historyTurns: number;
		historyCharacters: number;
		maxOutputTokens: number;
	};
	quota: AiAssistantQuotaSnapshot;
	effectiveSystemPrompt?: string;
}

export interface AiAssistantPublicInfo {
	botId: string;
	healthy: boolean;
	paused: boolean;
	modelId: string;
	queue: {
		queued: number;
		running: number;
	};
	allowAllMembers: boolean;
	roomIds: string[];
	capabilities: AiAssistantRuntimeSnapshot["capabilities"];
	quota: AiAssistantQuotaSnapshot;
}

export interface AiAssistantAdminAuditEntry {
	revision: number;
	at: string;
	actor: string | null;
	action: "save" | "restore";
	changedFields: string[];
}

export interface AiAssistantAdminTaskSummary {
	id: string;
	status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
	operation: string;
	createdAt: string;
	updatedAt: string;
	elapsedMs: number;
	phase: string | null;
	error: string | null;
	usage: {
		inputTokens: number | null;
		outputTokens: number | null;
	};
	source?: "matrix" | "site_chat" | "comment";
	deliveryStatus?: "pending" | "delivered" | "not_applicable";
	mayHaveProviderCompute?: boolean;
}

export interface AiAssistantActionLogEntry {
	id: string;
	at: string;
	taskId: string | null;
	source: "matrix" | "site_chat" | "comment";
	roomId: string;
	actor: string | null;
	tool: string;
	ok: boolean;
	errorCode: string | null;
	summary: string;
	elapsedMs: number;
}

export interface AiAssistantAdminDashboard {
	botId: string;
	configuration: AiAssistantSettingsSnapshot;
	runtime: AiAssistantRuntimeSnapshot;
	tasks: AiAssistantAdminTaskSummary[];
	audit?: AiAssistantAdminAuditEntry[];
	actionLogs?: AiAssistantActionLogEntry[];
}

export interface AiAssistantIdentityResponse {
	ok: true;
	botId: string;
	available: boolean;
}

export interface AiAssistantPreviewResponse {
	ok: true;
	answer: string;
	usage: {
		inputTokens?: number;
		outputTokens?: number;
	};
	elapsedMs: number;
}

export interface AiAssistantAvatarResponse {
	ok: true;
	mxcUrl: string;
}

export interface AiAssistantQuotaProbeResponse {
	ok: true;
	elapsedMs: number;
	dashboard: AiAssistantAdminDashboard;
}

export interface AiAssistantClearHistoryResponse {
	ok: true;
	clearedTasks: number;
	cacheCleared: boolean;
	dashboard: AiAssistantAdminDashboard;
}
