import type { StickerCategory, StickerPack } from "./emojiTypes";

function resolveStickerCategory(
	baseUrl: string,
	prefix: string,
): StickerCategory {
	const lowerUrl = baseUrl.toLowerCase();
	const lowerPrefix = prefix.toLowerCase();
	if (lowerUrl.endsWith("/qq") || lowerPrefix === "qq_") {
		return "qq";
	}
	if (lowerUrl.endsWith("/bmoji") || lowerPrefix === "bmoji_") {
		return "emoji";
	}
	return "sticker";
}

export interface RawStickerManifest {
	name?: string;
	prefix?: string;
	type?: string;
	icon?: string;
	items?: string[];
}

const manifests = new Map<string, Promise<StickerPack>>();

async function fetchPack(baseUrl: string): Promise<StickerPack> {
	const response = await fetch(baseUrl + "/info.json?v=20261128", {
		signal: AbortSignal.timeout(8000),
	});
	if (!response.ok) throw new Error("Sticker manifest unavailable");
	return manifestToPack(baseUrl, await response.json());
}

export function manifestToPack(baseUrl: string, data: RawStickerManifest): StickerPack {
	if (!Array.isArray(data.items) || !data.items.length) throw new Error("Empty sticker pack");
	const prefix = data.prefix || "";
	const category = resolveStickerCategory(baseUrl, prefix);
	const image = (name: string) =>
		baseUrl + "/" + encodeURIComponent(prefix + name) + "." + (data.type || "png");
	return {
		id: baseUrl,
		name: data.name || "表情包",
		iconUrl: image(data.icon || data.items[0]),
		category,
		items: data.items.map((name) => ({
			name, category, code: ":" + prefix + name + ":", url: image(name),
		})),
	};
}

export async function loadManifestPacks(urls: string[]): Promise<StickerPack[]> {
	const unique = new Set(urls.map((url) => url.trim().replace(/\/+$/, "")).filter(Boolean));
	const results = await Promise.allSettled(Array.from(unique, (url) => {
		let request = manifests.get(url);
		if (!request) {
			request = fetchPack(url);
			manifests.set(url, request);
			void request.catch(() => manifests.delete(url));
		}
		return request;
	}));
	return results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
}

export function schedulePickerIdle(task: () => void): () => void {
	if (typeof window.requestIdleCallback === "function") {
		const idle = window.requestIdleCallback(task);
		return () => window.cancelIdleCallback(idle);
	}
	const timeout = window.setTimeout(task, 80);
	return () => window.clearTimeout(timeout);
}
