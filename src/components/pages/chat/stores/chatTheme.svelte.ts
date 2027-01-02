import {
	type ChatAppearanceSettings,
	type ChatPanelSlot,
	type ChatWallpaperConfig,
	isChatPanelSlot,
	loadChatAppearanceSettings,
	loadDevPanelWallpaperPreviewEntries,
	resolveSlotWallpaperSrc,
	saveDevPanelWallpaperPreview,
	setRuntimeChatWallpaperCatalog,
} from "../chatAppearance";
import {
	CHAT_APPEARANCE_CHANGE_EVENT,
	CHAT_LAYOUT_PRESET_CHANGE_EVENT,
	CHAT_LAYOUT_STORAGE_KEY,
	CHAT_THEME_PRESET_CHANGE_EVENT,
	CHAT_THEME_STORAGE_KEY,
	type ChatLayoutPresetMeta,
	type ChatThemePresetMeta,
	DEFAULT_CHAT_LAYOUT_PRESET,
	DEFAULT_CHAT_THEME_PRESET,
	getChatLayoutPresets,
	getChatThemePresets,
	getSerializableChatPreferenceDefaults,
	normalizeChatLayoutPreset,
	normalizeChatThemePreset,
	readStoredChatLayoutPreset,
	readStoredChatThemePreset,
	registerChatLayoutPreset,
	registerChatThemePreset,
	syncChatPresetAttributesToDocument,
	updateChatAppearancePreferences,
	VALID_CHAT_LAYOUT_PRESETS,
	VALID_CHAT_THEME_PRESETS,
	writeChatLayoutPreset,
	writeChatThemePreset,
} from "../chatPreferences";

export {
	CHAT_APPEARANCE_CHANGE_EVENT,
	CHAT_LAYOUT_PRESET_CHANGE_EVENT,
	CHAT_LAYOUT_STORAGE_KEY,
	CHAT_THEME_PRESET_CHANGE_EVENT,
	CHAT_THEME_STORAGE_KEY,
	type ChatLayoutPresetMeta,
	type ChatThemePresetMeta,
	DEFAULT_CHAT_LAYOUT_PRESET,
	DEFAULT_CHAT_THEME_PRESET,
	getChatLayoutPresets,
	getChatThemePresets,
	getSerializableChatPreferenceDefaults,
	normalizeChatLayoutPreset,
	normalizeChatThemePreset,
	readStoredChatLayoutPreset,
	readStoredChatThemePreset,
	registerChatLayoutPreset,
	registerChatThemePreset,
	syncChatPresetAttributesToDocument,
	updateChatAppearancePreferences,
	VALID_CHAT_LAYOUT_PRESETS,
	VALID_CHAT_THEME_PRESETS,
	writeChatLayoutPreset,
	writeChatThemePreset,
};

export class ChatThemeStore {
	appearance: ChatAppearanceSettings = $state(loadChatAppearanceSettings());
	themePreset: string = $state(readStoredChatThemePreset());
	layoutPreset: string = $state(readStoredChatLayoutPreset());
	catalogRevision: number = $state(0);
	panelBgReady: boolean = $state(false);
	devPanelPreviews: Partial<Record<ChatPanelSlot, string>> = $state({});
	failedPanelBg: Record<ChatPanelSlot, boolean> = $state({
		left: false,
		center: false,
		right: false,
		input: false,
	});
	sideDragActive: { left: boolean; right: boolean } = $state({
		left: false,
		right: false,
	});

	private sideDragCounters: { left: number; right: number } = {
		left: 0,
		right: 0,
	};
	private devPanelPreviewIds: Partial<Record<ChatPanelSlot, string | null>> =
		{};
	private preloadedImageUrls: Set<string> = new Set();
	private destroyed = false;

	get themePresets(): ChatThemePresetMeta[] {
		return getChatThemePresets();
	}

	get layoutPresets(): ChatLayoutPresetMeta[] {
		return getChatLayoutPresets();
	}

	get effectivePanelBgUrls(): Record<ChatPanelSlot, string> {
		void this.catalogRevision;
		return {
			left: resolveSlotWallpaperSrc(
				"left",
				this.appearance,
				this.devPanelPreviews,
			),
			center: resolveSlotWallpaperSrc(
				"center",
				this.appearance,
				this.devPanelPreviews,
			),
			right: resolveSlotWallpaperSrc(
				"right",
				this.appearance,
				this.devPanelPreviews,
			),
			input: resolveSlotWallpaperSrc(
				"input",
				this.appearance,
				this.devPanelPreviews,
			),
		};
	}

	syncToDocument(): void {
		syncChatPresetAttributesToDocument(this.themePreset, this.layoutPreset);
	}

	setThemePreset(id: string): void {
		const next = normalizeChatThemePreset(id);
		this.themePreset = next;
		writeChatThemePreset(next);
	}

	setLayoutPreset(id: string): void {
		const next = normalizeChatLayoutPreset(id);
		this.layoutPreset = next;
		writeChatLayoutPreset(next);
	}

	updateAppearance(
		patch: Partial<ChatAppearanceSettings>,
		persist = true,
	): void {
		const next = updateChatAppearancePreferences(patch, persist, {
			current: this.appearance,
			devPreviewSlots: this.devPanelPreviews,
		});
		this.appearance = next;
		this.resetFailedPanelBg();
	}

	markPanelBgFailed(slot: ChatPanelSlot): void {
		this.failedPanelBg = { ...this.failedPanelBg, [slot]: true };
	}

	resetFailedPanelBg(): void {
		this.failedPanelBg = {
			left: false,
			center: false,
			right: false,
			input: false,
		};
	}

	enablePanelBackgroundsSoon(): void {
		if (this.panelBgReady || this.destroyed) return;
		if (
			typeof window !== "undefined" &&
			typeof window.requestAnimationFrame === "function"
		) {
			window.requestAnimationFrame(() => {
				if (!this.destroyed) this.panelBgReady = true;
			});
		} else {
			this.panelBgReady = true;
		}
	}

	preloadPanelBackgrounds(): (() => void) | undefined {
		if (!this.panelBgReady) return undefined;
		const urls = Object.values(this.effectivePanelBgUrls);
		const pending = urls.filter(
			(u) => Boolean(u) && !this.preloadedImageUrls.has(u),
		);
		if (pending.length === 0) return undefined;
		const run = () => {
			if (typeof Image === "undefined") return;
			for (const url of pending) {
				if (this.preloadedImageUrls.has(url)) continue;
				this.preloadedImageUrls.add(url);
				const img = new Image();
				img.decoding = "async";
				img.fetchPriority = "low";
				img.src = url;
			}
		};
		if (typeof window !== "undefined" && "requestIdleCallback" in window) {
			const id = window.requestIdleCallback(run, { timeout: 1200 });
			return () => window.cancelIdleCallback(id);
		}
		const timer = setTimeout(run, 100);
		return () => clearTimeout(timer);
	}

	handleSidePanelDragEnter(slot: "left" | "right", e: DragEvent): void {
		if (!import.meta.env.DEV) return;
		if (!e.dataTransfer?.types?.includes("Files")) return;
		e.preventDefault();
		e.stopPropagation();
		this.sideDragCounters[slot] += 1;
		this.sideDragActive = { ...this.sideDragActive, [slot]: true };
	}

	handleSidePanelDragOver(slot: "left" | "right", e: DragEvent): void {
		if (!import.meta.env.DEV) return;
		if (!e.dataTransfer?.types?.includes("Files")) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = "copy";
		}
		if (!this.sideDragActive[slot]) {
			this.sideDragActive = { ...this.sideDragActive, [slot]: true };
		}
	}

	handleSidePanelDragLeave(slot: "left" | "right", e: DragEvent): void {
		if (!import.meta.env.DEV) return;
		e.preventDefault();
		e.stopPropagation();
		this.sideDragCounters[slot] = Math.max(0, this.sideDragCounters[slot] - 1);
		if (this.sideDragCounters[slot] === 0) {
			this.sideDragActive = { ...this.sideDragActive, [slot]: false };
		}
	}

	async handleSidePanelDrop(
		slot: "left" | "right",
		e: DragEvent,
		notify?: (msg: string) => void,
	): Promise<void> {
		if (!import.meta.env.DEV) return;
		e.preventDefault();
		e.stopPropagation();
		this.sideDragCounters[slot] = 0;
		this.sideDragActive = { ...this.sideDragActive, [slot]: false };
		const files = Array.from(e.dataTransfer?.files || []);
		const imageFile = files.find((f) => f.type.startsWith("image/"));
		if (!imageFile) {
			notify?.("请拖入图片文件以预览面板壁纸");
			return;
		}
		try {
			await saveDevPanelWallpaperPreview(slot, imageFile);
			notify?.(
				slot === "left"
					? `已更新左侧面板壁纸预览：${imageFile.name}`
					: `已更新右侧面板壁纸预览：${imageFile.name}`,
			);
		} catch (err) {
			notify?.(
				`保存${slot === "left" ? "左侧" : "右侧"}面板壁纸预览失败：${err instanceof Error ? err.message : "本地存储不可用"}`,
			);
		}
	}

	attachListeners(): () => void {
		this.destroyed = false;
		this.syncToDocument();

		const handleChatAppearanceSync = (e: Event) => {
			const ce = e as CustomEvent<ChatAppearanceSettings | undefined>;
			this.appearance = ce.detail
				? { ...ce.detail }
				: loadChatAppearanceSettings();
			this.resetFailedPanelBg();
		};

		const handleCatalogChange = (e: Event) => {
			const ce = e as CustomEvent<ChatWallpaperConfig | undefined>;
			if (ce.detail) {
				setRuntimeChatWallpaperCatalog(ce.detail);
			}
			this.catalogRevision += 1;
			this.appearance = loadChatAppearanceSettings();
			this.resetFailedPanelBg();
		};

		const handleDevBgPreviewChange = (e: Event) => {
			if (!import.meta.env.DEV) return;
			const ce = e as CustomEvent<{
				slot?: ChatPanelSlot | "all";
				url?: string;
				cleared?: boolean;
				previewId?: string | null;
			}>;
			const slot = ce.detail?.slot;
			if (ce.detail?.cleared) {
				if (slot === "all" || !slot) {
					for (const oldUrl of Object.values(this.devPanelPreviews)) {
						if (oldUrl?.startsWith("blob:")) URL.revokeObjectURL(oldUrl);
					}
					this.devPanelPreviews = {};
					this.devPanelPreviewIds = {};
					this.resetFailedPanelBg();
				} else if (isChatPanelSlot(slot)) {
					const hasExpectedId =
						ce.detail !== null &&
						typeof ce.detail === "object" &&
						Object.hasOwn(ce.detail, "previewId");
					if (
						hasExpectedId &&
						this.devPanelPreviewIds[slot] !== (ce.detail.previewId ?? null)
					) {
						return;
					}
					const oldUrl = this.devPanelPreviews[slot];
					if (oldUrl?.startsWith("blob:")) URL.revokeObjectURL(oldUrl);
					const next = { ...this.devPanelPreviews };
					delete next[slot];
					this.devPanelPreviews = next;
					delete this.devPanelPreviewIds[slot];
					this.failedPanelBg = { ...this.failedPanelBg, [slot]: false };
				}
				return;
			}
			if (isChatPanelSlot(slot) && ce.detail?.url) {
				const oldUrl = this.devPanelPreviews[slot];
				if (oldUrl?.startsWith("blob:") && oldUrl !== ce.detail.url) {
					URL.revokeObjectURL(oldUrl);
				}
				this.devPanelPreviews = {
					...this.devPanelPreviews,
					[slot]: ce.detail.url,
				};
				this.devPanelPreviewIds[slot] =
					typeof ce.detail.previewId === "string" ? ce.detail.previewId : null;
				this.failedPanelBg = { ...this.failedPanelBg, [slot]: false };
			}
		};

		const handleThemePresetSync = (e: Event) => {
			const ce = e as CustomEvent<{ id?: string } | undefined>;
			const rawId = ce.detail?.id?.trim();
			const next = rawId
				? normalizeChatThemePreset(rawId)
				: readStoredChatThemePreset();
			if (next !== this.themePreset) {
				this.themePreset = next;
				syncChatPresetAttributesToDocument(next, undefined);
			}
		};

		const handleLayoutPresetSync = (e: Event) => {
			const ce = e as CustomEvent<{ id?: string } | undefined>;
			const rawId = ce.detail?.id?.trim();
			const next = rawId
				? normalizeChatLayoutPreset(rawId)
				: readStoredChatLayoutPreset();
			if (next !== this.layoutPreset) {
				this.layoutPreset = next;
				syncChatPresetAttributesToDocument(undefined, next);
			}
		};

		window.addEventListener(
			CHAT_APPEARANCE_CHANGE_EVENT,
			handleChatAppearanceSync,
		);
		window.addEventListener(
			"chat-wallpapers-catalog-change",
			handleCatalogChange,
		);
		window.addEventListener(
			CHAT_THEME_PRESET_CHANGE_EVENT,
			handleThemePresetSync,
		);
		window.addEventListener(
			CHAT_LAYOUT_PRESET_CHANGE_EVENT,
			handleLayoutPresetSync,
		);

		if (import.meta.env.DEV) {
			void loadDevPanelWallpaperPreviewEntries().then((entries) => {
				if (this.destroyed) {
					for (const entry of Object.values(entries)) {
						if (entry?.url?.startsWith("blob:")) URL.revokeObjectURL(entry.url);
					}
					return;
				}
				const nextUrls: Partial<Record<ChatPanelSlot, string>> = {};
				const nextIds: Partial<Record<ChatPanelSlot, string | null>> = {};
				for (const entry of Object.values(entries)) {
					if (!entry) continue;
					// 若挂载期间本页已通过事件设置过该槽，保留更新的本页预览不覆写
					if (this.devPanelPreviews[entry.slot]) {
						if (entry.url.startsWith("blob:")) URL.revokeObjectURL(entry.url);
						continue;
					}
					nextUrls[entry.slot] = entry.url;
					nextIds[entry.slot] = entry.previewId;
				}
				if (Object.keys(nextUrls).length > 0) {
					this.devPanelPreviews = { ...this.devPanelPreviews, ...nextUrls };
					this.devPanelPreviewIds = { ...this.devPanelPreviewIds, ...nextIds };
					this.resetFailedPanelBg();
				}
			});
			window.addEventListener(
				"chat-bg-preview-change",
				handleDevBgPreviewChange,
			);
		}

		return () => {
			this.destroyed = true;
			window.removeEventListener(
				CHAT_APPEARANCE_CHANGE_EVENT,
				handleChatAppearanceSync,
			);
			window.removeEventListener(
				"chat-wallpapers-catalog-change",
				handleCatalogChange,
			);
			window.removeEventListener(
				CHAT_THEME_PRESET_CHANGE_EVENT,
				handleThemePresetSync,
			);
			window.removeEventListener(
				CHAT_LAYOUT_PRESET_CHANGE_EVENT,
				handleLayoutPresetSync,
			);
			if (import.meta.env.DEV) {
				window.removeEventListener(
					"chat-bg-preview-change",
					handleDevBgPreviewChange,
				);
				for (const oldUrl of Object.values(this.devPanelPreviews)) {
					if (oldUrl?.startsWith("blob:")) URL.revokeObjectURL(oldUrl);
				}
			}
		};
	}
}
