import { safeGetStorageItem, safeSetStorageItem } from "@/utils/setting-utils";
import {
	applyChatAppearanceToDocument,
	CHAT_APPEARANCE_BG_DEFAULT_VERSION,
	CHAT_APPEARANCE_STORAGE_KEY,
	CHAT_PANEL_SLOTS,
	type ChatAppearanceSettings,
	type ChatBackgroundStyle,
	type ChatDensity,
	type ChatFontSize,
	type ChatPanelBgTransform,
	type ChatPanelSlot,
	DEFAULT_CHAT_BG_STYLE,
	DEFAULT_CHAT_HUE,
	DEFAULT_CHAT_PANEL_TRANSFORM,
	DEFAULT_CHAT_WALLPAPER_OPACITY,
	loadChatAppearanceSettings,
} from "./chatAppearance";

export interface ChatThemePresetMeta {
	id: string;
	label: string;
	description: string;
	previewAccent?: string;
}

export interface ChatLayoutPresetMeta {
	id: string;
	label: string;
	description: string;
}

export interface SerializableChatPreferenceDefaults {
	themeStorageKey: string;
	layoutStorageKey: string;
	appearanceStorageKey: string;
	defaultThemePreset: string;
	defaultLayoutPreset: string;
	validThemePresets: readonly string[];
	validLayoutPresets: readonly string[];
	defaultHue: number;
	defaultBgStyle: ChatBackgroundStyle;
	validBgStyles: readonly ChatBackgroundStyle[];
	defaultDensity: ChatDensity;
	validDensities: readonly ChatDensity[];
	defaultFontSize: ChatFontSize;
	validFontSizes: readonly ChatFontSize[];
	panelSlots: readonly ChatPanelSlot[];
	defaultWallpaperOpacity: number;
	defaultTransform: ChatPanelBgTransform;
	bgDefaultVersion: number;
}

export interface UpdateChatAppearanceOptions {
	current?: ChatAppearanceSettings;
	devPreviewSlots?: Partial<Record<ChatPanelSlot, unknown>>;
}

export const CHAT_THEME_STORAGE_KEY: string = "fireflyChatThemePreset";
export const CHAT_LAYOUT_STORAGE_KEY: string = "fireflyChatLayoutPreset";
export const DEFAULT_CHAT_THEME_PRESET: string = "default";
export const DEFAULT_CHAT_LAYOUT_PRESET: string = "default";

export const VALID_CHAT_THEME_PRESETS: readonly [
	"default",
	"glass",
	"minimal",
] = ["default", "glass", "minimal"] as const;

export const VALID_CHAT_LAYOUT_PRESETS: readonly ["default", "focus"] = [
	"default",
	"focus",
] as const;

export const VALID_CHAT_BG_STYLES: readonly ChatBackgroundStyle[] = [
	"wallpaper",
	"solid",
	"dots",
	"glow",
] as const;

export const VALID_CHAT_DENSITIES: readonly ChatDensity[] = [
	"comfortable",
	"compact",
] as const;

export const VALID_CHAT_FONT_SIZES: readonly ChatFontSize[] = [
	"sm",
	"md",
	"lg",
] as const;

export const CHAT_THEME_PRESET_CHANGE_EVENT: string =
	"chat-theme-preset-change";
export const CHAT_LAYOUT_PRESET_CHANGE_EVENT: string =
	"chat-layout-preset-change";
export const CHAT_APPEARANCE_CHANGE_EVENT: string = "chatAppearanceChange";

const BUILTIN_THEME_PRESETS: readonly ChatThemePresetMeta[] = [
	{
		id: "default",
		label: "默认浮光",
		description: "原版三栏毛玻璃工作台质感，完整保留默认视觉",
	},
	{
		id: "glass",
		label: "极光通透",
		description: "更高透明度的液态毛玻璃与柔和描边，突出壁纸层次",
	},
	{
		id: "minimal",
		label: "极简素雅",
		description: "纯净实色卡片与细线分隔，减少模糊干扰，专注阅读",
	},
];

const BUILTIN_LAYOUT_PRESETS: readonly ChatLayoutPresetMeta[] = [
	{
		id: "default",
		label: "经典三栏",
		description: "左侧房间与成员、中间聊天流、右侧点歌台完整三栏布局",
	},
	{
		id: "focus",
		label: "沉浸双栏",
		description: "将左侧房间栏收起为按需抽屉，释放更多对话与点歌视野",
	},
];

const themeRegistry: Map<string, ChatThemePresetMeta> = new Map(
	BUILTIN_THEME_PRESETS.map((preset) => [preset.id, preset]),
);

const layoutRegistry: Map<string, ChatLayoutPresetMeta> = new Map(
	BUILTIN_LAYOUT_PRESETS.map((preset) => [preset.id, preset]),
);

export function registerChatThemePreset(preset: ChatThemePresetMeta): void {
	const id = preset.id.trim();
	if (!id) return;
	themeRegistry.set(id, { ...preset, id });
}

export function getChatThemePresets(): ChatThemePresetMeta[] {
	return Array.from(themeRegistry.values());
}

export function registerChatLayoutPreset(preset: ChatLayoutPresetMeta): void {
	const id = preset.id.trim();
	if (!id) return;
	layoutRegistry.set(id, { ...preset, id });
}

export function getChatLayoutPresets(): ChatLayoutPresetMeta[] {
	return Array.from(layoutRegistry.values());
}

export function normalizeChatThemePreset(raw: unknown): string {
	if (typeof raw !== "string") return DEFAULT_CHAT_THEME_PRESET;
	const clean = raw.trim();
	if (!clean || clean === "classic") return DEFAULT_CHAT_THEME_PRESET;
	return themeRegistry.has(clean) ? clean : DEFAULT_CHAT_THEME_PRESET;
}

export function normalizeChatLayoutPreset(raw: unknown): string {
	if (typeof raw !== "string") return DEFAULT_CHAT_LAYOUT_PRESET;
	const clean = raw.trim();
	if (!clean) return DEFAULT_CHAT_LAYOUT_PRESET;
	return layoutRegistry.has(clean) ? clean : DEFAULT_CHAT_LAYOUT_PRESET;
}

function readStorageItem(key: string): string | null {
	if (typeof window === "undefined") return null;
	return safeGetStorageItem(key);
}

function writeStorageItem(key: string, value: string): void {
	if (typeof window === "undefined") return;
	safeSetStorageItem(key, value);
}

export function readStoredChatThemePreset(): string {
	return normalizeChatThemePreset(readStorageItem(CHAT_THEME_STORAGE_KEY));
}

export function readStoredChatLayoutPreset(): string {
	return normalizeChatLayoutPreset(readStorageItem(CHAT_LAYOUT_STORAGE_KEY));
}

export function syncChatPresetAttributesToDocument(
	themePreset?: string,
	layoutPreset?: string,
): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	if (themePreset !== undefined) {
		root.setAttribute("data-chat-theme", normalizeChatThemePreset(themePreset));
	}
	if (layoutPreset !== undefined) {
		root.setAttribute(
			"data-chat-layout",
			normalizeChatLayoutPreset(layoutPreset),
		);
	}
}

export function writeChatThemePreset(id: string): string {
	const next = normalizeChatThemePreset(id);
	writeStorageItem(CHAT_THEME_STORAGE_KEY, next);
	syncChatPresetAttributesToDocument(next, undefined);
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent(CHAT_THEME_PRESET_CHANGE_EVENT, {
				detail: { id: next },
			}),
		);
	}
	return next;
}

export function writeChatLayoutPreset(id: string): string {
	const next = normalizeChatLayoutPreset(id);
	writeStorageItem(CHAT_LAYOUT_STORAGE_KEY, next);
	syncChatPresetAttributesToDocument(undefined, next);
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent(CHAT_LAYOUT_PRESET_CHANGE_EVENT, {
				detail: { id: next },
			}),
		);
	}
	return next;
}

function normalizeAppearancePatch(
	base: ChatAppearanceSettings,
	patch: Partial<ChatAppearanceSettings>,
): ChatAppearanceSettings {
	const nextHue =
		typeof patch.chatHue === "number" && Number.isFinite(patch.chatHue)
			? Math.min(360, Math.max(0, Math.round(patch.chatHue)))
			: base.chatHue;
	const nextBgStyle: ChatBackgroundStyle =
		patch.chatBgStyle && VALID_CHAT_BG_STYLES.includes(patch.chatBgStyle)
			? patch.chatBgStyle
			: base.chatBgStyle;
	const nextDensity: ChatDensity =
		patch.chatDensity && VALID_CHAT_DENSITIES.includes(patch.chatDensity)
			? patch.chatDensity
			: base.chatDensity;
	const nextFontSize: ChatFontSize =
		patch.chatFontSize && VALID_CHAT_FONT_SIZES.includes(patch.chatFontSize)
			? patch.chatFontSize
			: base.chatFontSize;

	return {
		...base,
		...patch,
		chatHue: nextHue,
		chatBgStyle: nextBgStyle,
		chatDensity: nextDensity,
		chatFontSize: nextFontSize,
	};
}

export function updateChatAppearancePreferences(
	patch: Partial<ChatAppearanceSettings>,
	persist = true,
	options?: UpdateChatAppearanceOptions,
): ChatAppearanceSettings {
	const base = options?.current ?? loadChatAppearanceSettings();
	const next = normalizeAppearancePatch(base, patch);
	applyChatAppearanceToDocument(next, persist, options?.devPreviewSlots);
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent(CHAT_APPEARANCE_CHANGE_EVENT, { detail: next }),
		);
	}
	return next;
}

export function getSerializableChatPreferenceDefaults(): SerializableChatPreferenceDefaults {
	return {
		themeStorageKey: CHAT_THEME_STORAGE_KEY,
		layoutStorageKey: CHAT_LAYOUT_STORAGE_KEY,
		appearanceStorageKey: CHAT_APPEARANCE_STORAGE_KEY,
		defaultThemePreset: DEFAULT_CHAT_THEME_PRESET,
		defaultLayoutPreset: DEFAULT_CHAT_LAYOUT_PRESET,
		validThemePresets: [...VALID_CHAT_THEME_PRESETS],
		validLayoutPresets: [...VALID_CHAT_LAYOUT_PRESETS],
		defaultHue: DEFAULT_CHAT_HUE,
		defaultBgStyle: DEFAULT_CHAT_BG_STYLE,
		validBgStyles: [...VALID_CHAT_BG_STYLES],
		defaultDensity: "comfortable",
		validDensities: [...VALID_CHAT_DENSITIES],
		defaultFontSize: "md",
		validFontSizes: [...VALID_CHAT_FONT_SIZES],
		panelSlots: [...CHAT_PANEL_SLOTS],
		defaultWallpaperOpacity: DEFAULT_CHAT_WALLPAPER_OPACITY,
		defaultTransform: { ...DEFAULT_CHAT_PANEL_TRANSFORM },
		bgDefaultVersion: CHAT_APPEARANCE_BG_DEFAULT_VERSION,
	};
}
