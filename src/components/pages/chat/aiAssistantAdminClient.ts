import type {
	AiAssistantAdminDashboard,
	AiAssistantAvatarResponse,
	AiAssistantIdentityResponse,
	AiAssistantPreviewResponse,
	AiAssistantSettings,
} from "./aiAssistantAdminTypes";
import { normalizeServerUrl } from "./services/format";

const DEFAULT_CHAT_SERVER = "https://chat-server.lengxiqwq.com";

export class AiAssistantAdminApiError extends Error {
	readonly status: number;
	readonly code?: string;

	constructor(message: string, status: number, code?: string) {
		super(message);
		this.name = "AiAssistantAdminApiError";
		this.status = status;
		this.code = code;
	}
}

interface AiAssistantApiEnvelope {
	ok?: boolean;
	error?: unknown;
	code?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultErrorMessage(status: number): string {
	if (status === 401) return "登录状态已失效，请重新登录后重试。";
	if (status === 403) return "当前账号没有管理权限。";
	if (status === 409) return "配置已被其他操作更新，请先加载最新版本。";
	if (status === 503) return "AI 管理服务暂不可用，请稍后重试。";
	return "请求失败，请检查网络后重试。";
}

export function isUploadedChatAvatarUrl(
	avatarUrl: string,
	chatServerUrl: string,
): boolean {
	if (!avatarUrl.trim()) return false;
	try {
		const parsed = new URL(avatarUrl.trim());
		const chatServerBase =
			normalizeServerUrl(chatServerUrl) || DEFAULT_CHAT_SERVER;
		const allowedOrigins = new Set([
			new URL(DEFAULT_CHAT_SERVER).origin,
			new URL(chatServerBase).origin,
		]);
		return (
			allowedOrigins.has(parsed.origin) &&
			/^\/api\/avatars\/[a-f0-9]{24}\.(?:png|jpg|webp)$/i.test(
				parsed.pathname,
			) &&
			!parsed.search &&
			!parsed.hash
		);
	} catch {
		return false;
	}
}

export async function convertAiAssistantAvatarToMxc(
	chatServerUrl: string,
	token: string,
	botId: string,
	avatarUrl: string,
	signal: AbortSignal,
): Promise<string> {
	if (!isUploadedChatAvatarUrl(avatarUrl, chatServerUrl)) {
		throw new Error("请先选择并上传本地头像图片。");
	}
	const result = await requestJson<AiAssistantAvatarResponse>(
		chatServerUrl,
		token,
		"/api/ai/admin/avatar",
		{
			method: "POST",
			body: { botId, avatarUrl },
			signal,
		},
	);
	const mxcUrl = typeof result.mxcUrl === "string" ? result.mxcUrl.trim() : "";
	if (result.ok !== true || !/^mxc:\/\/[^/?#\s]+\/[^?#\s]+$/.test(mxcUrl)) {
		throw new Error("AI 管理服务没有返回有效的 Matrix 头像地址。");
	}
	return mxcUrl;
}

async function requestJson<T>(
	chatServerUrl: string,
	token: string,
	path: string,
	options: {
		method?: "GET" | "POST";
		body?: unknown;
		signal: AbortSignal;
	},
): Promise<T> {
	const baseUrl = normalizeServerUrl(chatServerUrl) || DEFAULT_CHAT_SERVER;
	const headers = new Headers({ Accept: "application/json" });
	if (token.trim()) headers.set("Authorization", `Bearer ${token.trim()}`);
	const init: RequestInit = {
		method: options.method ?? "GET",
		headers,
		signal: options.signal,
	};
	if (options.body !== undefined) {
		headers.set("Content-Type", "application/json");
		init.body = JSON.stringify(options.body);
	}

	const response = await fetch(baseUrl + path, init);
	let payload: unknown = null;
	try {
		payload = await response.json();
	} catch {
		payload = null;
	}

	const envelope = isRecord(payload) ? (payload as AiAssistantApiEnvelope) : {};
	if (!response.ok || envelope.ok === false) {
		const message =
			typeof envelope.error === "string" && envelope.error.trim()
				? envelope.error.trim()
				: defaultErrorMessage(response.status);
		const code = typeof envelope.code === "string" ? envelope.code : undefined;
		throw new AiAssistantAdminApiError(message, response.status, code);
	}
	return payload as T;
}

const cachedAiIdentities: Map<string, AiAssistantIdentityResponse> = new Map();

export function matchesAiAssistantSeed(
	botId: string,
	currentUserKey: string,
	currentMatrixId?: string | null,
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

export function getAiAssistantIdentity(
	chatServerUrl: string,
	token: string,
	signal: AbortSignal,
): Promise<AiAssistantIdentityResponse> {
	return requestJson(chatServerUrl, token, "/api/ai/identity", { signal });
}

export async function getCachedAiAssistantIdentity(
	chatServerUrl: string,
	token: string,
	signal: AbortSignal,
): Promise<AiAssistantIdentityResponse> {
	const baseUrl = normalizeServerUrl(chatServerUrl) || DEFAULT_CHAT_SERVER;
	const cacheKey = `${baseUrl}|${token.trim()}`;
	const cached = cachedAiIdentities.get(cacheKey);
	if (cached) return cached;
	const identity = await getAiAssistantIdentity(chatServerUrl, token, signal);
	if (identity.available && identity.botId) {
		cachedAiIdentities.set(cacheKey, identity);
	}
	return identity;
}

export async function getAiAssistantDashboard(
	chatServerUrl: string,
	token: string,
	botId: string,
	signal: AbortSignal,
): Promise<AiAssistantAdminDashboard> {
	const result = await requestJson<{
		ok: true;
		dashboard: AiAssistantAdminDashboard;
	}>(chatServerUrl, token, `/api/ai/admin?botId=${encodeURIComponent(botId)}`, {
		signal,
	});
	return result.dashboard;
}

export async function saveAiAssistantSettings(
	chatServerUrl: string,
	token: string,
	botId: string,
	expectedRevision: number,
	settings: AiAssistantSettings,
	signal: AbortSignal,
): Promise<AiAssistantAdminDashboard> {
	const result = await requestJson<{
		ok: true;
		dashboard: AiAssistantAdminDashboard;
	}>(chatServerUrl, token, "/api/ai/admin/settings", {
		method: "POST",
		body: { botId, expectedRevision, settings },
		signal,
	});
	return result.dashboard;
}

export async function restoreAiAssistantSettings(
	chatServerUrl: string,
	token: string,
	botId: string,
	expectedRevision: number,
	signal: AbortSignal,
): Promise<AiAssistantAdminDashboard> {
	const result = await requestJson<{
		ok: true;
		dashboard: AiAssistantAdminDashboard;
	}>(chatServerUrl, token, "/api/ai/admin/restore", {
		method: "POST",
		body: { botId, expectedRevision },
		signal,
	});
	return result.dashboard;
}

export function previewAiAssistant(
	chatServerUrl: string,
	token: string,
	botId: string,
	text: string,
	settings: AiAssistantSettings,
	signal: AbortSignal,
): Promise<AiAssistantPreviewResponse> {
	return requestJson(chatServerUrl, token, "/api/ai/admin/preview", {
		method: "POST",
		body: { botId, text, settings },
		signal,
	});
}

export async function cancelAiAssistantTask(
	chatServerUrl: string,
	token: string,
	botId: string,
	taskId: string,
	signal: AbortSignal,
): Promise<{ mayHaveProviderCompute?: boolean }> {
	const result = await requestJson<{
		ok: true;
		mayHaveProviderCompute?: boolean;
	}>(
		chatServerUrl,
		token,
		`/api/ai/admin/tasks/${encodeURIComponent(taskId)}/cancel`,
		{
			method: "POST",
			body: { botId },
			signal,
		},
	);
	return { mayHaveProviderCompute: result.mayHaveProviderCompute };
}
