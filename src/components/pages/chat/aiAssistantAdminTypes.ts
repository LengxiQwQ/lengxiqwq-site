export interface AiAssistantSettings {
	profile: {
		nickname: string;
		avatarUrl: string;
		bio: string;
	};
	aliases: string[];
	persona: {
		instructions: string;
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
	};
	context: {
		scope: "thread";
		historyTurns: number;
		historyCharacters: number;
		maxOutputTokens: number;
	};
	quota: AiAssistantQuotaSnapshot;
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

export interface AiAssistantAdminDashboard {
	botId: string;
	configuration: AiAssistantSettingsSnapshot;
	runtime: AiAssistantRuntimeSnapshot;
	tasks: AiAssistantAdminTaskSummary[];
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
