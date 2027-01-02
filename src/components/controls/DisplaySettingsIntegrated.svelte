<script lang="ts">
import {
	WALLPAPER_BANNER,
	WALLPAPER_FULLSCREEN,
	WALLPAPER_NONE,
	WALLPAPER_OVERLAY,
} from "@constants/constants";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import {
	getDefaultBannerCarouselEnabled,
	getDefaultBannerTitleEnabled,
	getDefaultCardBorderEnabled,
	getDefaultCardFollowThemeEnabled,
	getDefaultFullscreenLayout,
	getDefaultGradientEnabled,
	getDefaultHue,
	getDefaultOverlayBlur,
	getDefaultOverlayCardOpacity,
	getDefaultOverlayOpacity,
	getDefaultSakuraEnabled,
	getDefaultWavesEnabled,
	getFollowWallpaperHue,
	getHue,
	getPresetHueForWallpaper,
	getStoredBannerCarouselEnabled,
	getStoredBannerTitleEnabled,
	getStoredCardBorderEnabled,
	getStoredCardFollowThemeEnabled,
	getStoredFullscreenLayout,
	getStoredGradientEnabled,
	getStoredOverlayBlur,
	getStoredOverlayCardOpacity,
	getStoredOverlayOpacity,
	getStoredSakuraEnabled,
	getStoredWallpaperMode,
	getStoredWavesEnabled,
	getThemeHueMode,
	getWallpaperHuePresets,
	normalizeWallpaperKey,
	safeGetStorageItem,
	safeRemoveStorageItem,
	safeSetStorageItem,
	saveWallpaperPresetHue,
	setBannerCarouselEnabled,
	setBannerTitleEnabled,
	setCardBorderEnabled,
	setCardFollowThemeEnabled,
	setFollowWallpaperHue,
	setFullscreenLayout,
	setGradientEnabled,
	setHue,
	setOverlayBlur,
	setOverlayCardOpacity,
	setOverlayOpacity,
	setSakuraEnabled,
	setThemeHueMode,
	setWallpaperMode,
	setWavesEnabled,
	type ThemeHueMode,
} from "@utils/setting-utils";
import { onMount } from "svelte";
import Icon from "@/components/common/Icon.svelte";
import { HOME_THEME_CHANGE_EVENT } from "@/components/home-themes/registry";
import { themeRuntime } from "@/components/home-themes/services/themeRuntime.svelte";
import {
	applyChatAppearanceToDocument,
	CHAT_PANEL_SLOTS,
	type ChatAppearanceSettings,
	type ChatBackgroundStyle,
	type ChatFontSize,
	type ChatPanelBgTransform,
	type ChatPanelSlot,
	type ChatWallpaperConfig,
	type ChatWallpaperDisplayMode,
	type ChatWallpaperItem,
	clearDevPanelWallpaperPreviewChecked,
	DEFAULT_CHAT_HUE,
	DEFAULT_CHAT_PANEL_TRANSFORM,
	dispatchLocalDevPreviewDismissed,
	getChatWallpaperConfig,
	getChatWallpaperItemById,
	getChatWallpaperItems,
	getDefaultChatAppearance,
	getDevPanelWallpaperBlobChecked,
	getDevPreviewTransformKey,
	isChatPanelSlot,
	itemToPanelTransform,
	loadChatAppearanceSettings,
	loadDevPanelWallpaperPreviewMeta,
	resolveSlotEffectiveTransform,
	saveDevPanelWallpaperPreview,
	setRuntimeChatWallpaperCatalog,
} from "@/components/pages/chat/chatAppearance";
import {
	CHAT_APPEARANCE_CHANGE_EVENT,
	CHAT_LAYOUT_PRESET_CHANGE_EVENT,
	CHAT_THEME_PRESET_CHANGE_EVENT,
	DEFAULT_CHAT_LAYOUT_PRESET,
	DEFAULT_CHAT_THEME_PRESET,
	getChatLayoutPresets,
	getChatThemePresets,
	normalizeChatLayoutPreset,
	normalizeChatThemePreset,
	readStoredChatLayoutPreset,
	readStoredChatThemePreset,
	syncChatPresetAttributesToDocument,
	updateChatAppearancePreferences,
	writeChatLayoutPreset,
	writeChatThemePreset,
} from "@/components/pages/chat/chatPreferences";
import { downloadMusicTrace } from "@/components/pages/chat/musicTrace";
import {
	backgroundWallpaper,
	displaySettingsConfig,
	siteConfig,
} from "@/config";
import {
	SITE_SETTINGS_SCOPE_EVENT,
	SITE_WALLPAPER_CHANGE_EVENT,
} from "@/core/siteActions";
import type { FullscreenWallpaperLayout, WALLPAPER_MODE } from "@/types/config";
import {
	extractDominantHue,
	getActiveWallpaperImg,
} from "@/utils/color-extract-utils";
import { FLOATING_PANEL_CLOSE_EVENT } from "@/utils/floating-panel-utils";
import {
	acknowledgeCommittedChatSlotSelections,
	acknowledgeCommittedChatTransformEdits,
	type ChatSlotSelectionLedger,
	type ChatTransformEditLedger,
	clearChatItemTransformEdit,
	clearChatSlotSelectionEdit,
	clearPendingChatUploadSlot,
	createChatSlotSelectionLedger,
	createChatTransformEditLedger,
	createPendingChatUploadState,
	type DevChatWallpapersBaseline,
	type DevHuePresetsBaseline,
	executeSaveChatWallpapers,
	executeSaveWallpaperHuePresets,
	fetchDevChatWallpapersBaseline,
	fetchDevHuePresetsBaseline,
	type PendingChatUploadState,
	promotePreviewTransform,
	reconcileChatRefreshWithLocalEdits,
	reconcileChatSlotSelectionLedgerOnRefresh,
	reconcileChatTransformLedgerOnRefresh,
	reconcileSelectedWallpapersOnRefresh,
	recordChatItemTransformEdit,
	recordChatSlotSelectionEdit,
	snapshotChatSlotSelectionRevisions,
	snapshotChatTransformEditRevisions,
} from "./displaySettingsSave";
import PlaybackDiagnostics from "./PlaybackDiagnostics.svelte";

type OverlaySliderItem = {
	key: "opacity" | "blur" | "cardOpacity";
	enabled: boolean;
	label: string;
	displayValue: string;
	ariaLabel: string;
	min: number;
	max: number;
	step: number;
	value: number;
	onValueChange: (value: number) => void;
};

type TabKey = "appearance" | "wallpaper" | "effects" | "developer";

type WallpaperOption = {
	id: string;
	src: string;
	name: string;
	device: "desktop" | "mobile";
	index: number;
};

let hue = $state(getHue());
const defaultHue = getDefaultHue();
let followWallpaperHue = $state(getFollowWallpaperHue());
let themeHueMode = $state<ThemeHueMode>(getThemeHueMode());
let wallpaperPresets = $state<Record<string, number>>(getWallpaperHuePresets());
let wallpaperOptions = $state(parseWallpaperOptions());
let activeWallpaperSrc = $state<string>("");
let selectedWallpaperSrc = $state<string>("");
let userPinnedSelection = $state<boolean>(false);
let isDevHuePreviewActive = $state<boolean>(false);
let savedHueBeforePreview: number | null = null;
let suppressHuePersistOnce = false;
let isSavingConfig = $state<boolean>(false);
let saveStatusMessage = $state<string>("");
let isMobileViewport = $state(false);
let isChatPage = $state(false);
const isDev = import.meta.env.DEV;
let chatCatalog = $state<ChatWallpaperConfig>(getChatWallpaperConfig());
let chatAppearance = $state<ChatAppearanceSettings>(getDefaultChatAppearance());
const chatThemePresets = getChatThemePresets();
const chatLayoutPresets = getChatLayoutPresets();
let chatThemePreset = $state<string>(DEFAULT_CHAT_THEME_PRESET);
let chatLayoutPreset = $state<string>(DEFAULT_CHAT_LAYOUT_PRESET);
let activeChatBgSlot = $state<ChatPanelSlot>("center");
let devPreviewPanels = $state<Partial<Record<ChatPanelSlot, string>>>({});
let devPreviewIds = $state<Partial<Record<ChatPanelSlot, string | null>>>({});
let isSavingChatWallpapers = $state(false);
let chatWallpaperSaveStatus = $state("");
let chatBaseline = $state<DevChatWallpapersBaseline | null>(null);
let chatNeedsRefresh = $state(false);
let isRefreshingChatBaseline = $state(false);
let pendingChatUploads = $state<PendingChatUploadState>(
	createPendingChatUploadState(),
);
let chatTransformLedger = $state<ChatTransformEditLedger>(
	createChatTransformEditLedger(),
);
let chatSlotSelectionLedger = $state<ChatSlotSelectionLedger>(
	createChatSlotSelectionLedger(),
);
const previewTransformRevisions: Record<ChatPanelSlot, number> = {
	left: 0,
	center: 0,
	right: 0,
	input: 0,
};
let chatPendingEpoch = 0;
let devPreviewInitAborted = false;
const ownClearingPreviewIds: Partial<Record<ChatPanelSlot, string>> = {};
let chatSaveStatusTimer: ReturnType<typeof setTimeout> | null = null;
let keepChatSaveStatusSticky = false;
let hueBaseline = $state<DevHuePresetsBaseline | null>(null);
let hueNeedsRefresh = $state(false);
let isRefreshingHueBaseline = $state(false);
let hueSaveStatusTimer: ReturnType<typeof setTimeout> | null = null;
let panelEverOpened = $state(false);

const CHAT_BG_SLOT_ITEMS: { slot: ChatPanelSlot; label: string }[] = [
	{ slot: "left", label: "左栏" },
	{ slot: "center", label: "中栏" },
	{ slot: "right", label: "右栏" },
	{ slot: "input", label: "输入框" },
];

const hasAnyDevPreview = $derived(
	CHAT_PANEL_SLOTS.some((slot) => Boolean(devPreviewPanels[slot])),
);

const activeSlotHasDevPreview = $derived(
	Boolean(isDev && devPreviewPanels[activeChatBgSlot]),
);

const isExistingItemEditLocked = $derived(
	Boolean(isDev && !activeSlotHasDevPreview && !chatBaseline),
);

const hasDeletedItemLedgerEdits = $derived(
	chatTransformLedger.deletedItemIds.length > 0,
);

const hasUnresolvedLocalConflicts = $derived(
	Object.keys(chatTransformLedger.conflicts).length > 0 ||
		Object.keys(chatSlotSelectionLedger.conflicts).length > 0,
);

const activeSelectedId = $derived(
	chatAppearance.selectedWallpapers[activeChatBgSlot] ?? "",
);

const activePresetItem = $derived.by(() => {
	void chatCatalog;
	return getChatWallpaperItemById(activeSelectedId, activeChatBgSlot);
});

const activeSlotWallpaperItems = $derived.by(() => {
	void chatCatalog;
	return getChatWallpaperItems(activeChatBgSlot);
});

const activePanelTransform = $derived.by(() => {
	void chatCatalog;
	return resolveSlotEffectiveTransform(
		activeChatBgSlot,
		chatAppearance,
		activeSlotHasDevPreview,
	);
});

const activeItemBaselineTransform = $derived(
	activePresetItem
		? itemToPanelTransform(activePresetItem)
		: DEFAULT_CHAT_PANEL_TRANSFORM,
);

const isActivePanelTransformModified = $derived.by(() => {
	if (activeSlotHasDevPreview) return true;
	if (!activePresetItem) return false;
	const a = activePanelTransform;
	const b = activeItemBaselineTransform;
	return (
		a.mode !== b.mode ||
		a.fit !== b.fit ||
		a.opacity !== b.opacity ||
		a.scale !== b.scale ||
		a.offsetX !== b.offsetX ||
		a.offsetY !== b.offsetY ||
		a.blurEnabled !== b.blurEnabled ||
		a.blur !== b.blur
	);
});

const isChatHueDefault = $derived(chatAppearance.chatHue === DEFAULT_CHAT_HUE);
const isChatBgDefault = $derived.by(() => {
	void chatCatalog;
	const defaults = getDefaultChatAppearance();
	const sameSelection = CHAT_PANEL_SLOTS.every(
		(slot) =>
			chatAppearance.selectedWallpapers[slot] ===
			defaults.selectedWallpapers[slot],
	);
	const noDevOverrides =
		!isDev ||
		(!hasAnyDevPreview &&
			Object.keys(chatAppearance.devItemTransforms).length === 0);
	return (
		chatAppearance.chatBgStyle === defaults.chatBgStyle &&
		sameSelection &&
		noDevOverrides
	);
});
const isChatLayoutDefault = $derived.by(() => {
	const defaults = getDefaultChatAppearance();
	return (
		chatAppearance.chatFontSize === defaults.chatFontSize &&
		chatAppearance.chatDensity === defaults.chatDensity &&
		chatThemePreset === DEFAULT_CHAT_THEME_PRESET &&
		chatLayoutPreset === DEFAULT_CHAT_LAYOUT_PRESET
	);
});

function updateChatThemePreset(id: string) {
	chatThemePreset = writeChatThemePreset(id);
}

function updateChatLayoutPreset(id: string) {
	chatLayoutPreset = writeChatLayoutPreset(id);
}

function updateChatSetting<K extends keyof ChatAppearanceSettings>(
	key: K,
	value: ChatAppearanceSettings[K],
) {
	chatAppearance = updateChatAppearancePreferences({ [key]: value }, true, {
		current: chatAppearance,
		devPreviewSlots: devPreviewPanels,
	});
	requestAnimationFrame(refreshAllRangeProgress);
}

function resolveChatWallpaperThumbSrc(wp: ChatWallpaperItem): string {
	if (wp.thumbSrc) return wp.thumbSrc;
	if (wp.src.startsWith("/wallpapers/chat/") && !wp.src.includes("/thumbs/")) {
		return wp.src.replace(
			/(\/wallpapers\/chat\/[^/]+\/)([^/]+)$/,
			"$1thumbs/$2",
		);
	}
	return wp.src;
}

function setLocalPreviewSlot(
	slot: ChatPanelSlot,
	marker: string,
	previewId: string | null,
) {
	if (chatSlotSelectionLedger.entries[slot]?.previewId) {
		chatSlotSelectionLedger = clearChatSlotSelectionEdit(
			chatSlotSelectionLedger,
			slot,
		);
	}
	devPreviewPanels = {
		...devPreviewPanels,
		[slot]: marker,
	};
	devPreviewIds = {
		...devPreviewIds,
		[slot]: previewId,
	};
}

function removeLocalPreviewSlot(
	slot: ChatPanelSlot,
	expectedPreviewId?: string | null,
): boolean {
	if (!devPreviewPanels[slot]) return false;
	if (
		expectedPreviewId !== undefined &&
		(devPreviewIds[slot] ?? null) !== expectedPreviewId
	) {
		return false;
	}
	const nextPanels = { ...devPreviewPanels };
	const nextIds = { ...devPreviewIds };
	if (chatSlotSelectionLedger.entries[slot]?.previewId) {
		chatSlotSelectionLedger = clearChatSlotSelectionEdit(
			chatSlotSelectionLedger,
			slot,
		);
	}
	delete nextPanels[slot];
	delete nextIds[slot];
	devPreviewPanels = nextPanels;
	devPreviewIds = nextIds;
	return true;
}

function dismissLocalPreviewSlot(
	slot: ChatPanelSlot,
	expectedPreviewId: string | null,
	notifyCanvas: boolean,
) {
	const removed = removeLocalPreviewSlot(slot, expectedPreviewId);
	if (removed) {
		if (notifyCanvas) {
			dispatchLocalDevPreviewDismissed(slot, expectedPreviewId);
		}
		if (isChatPage) {
			applyChatAppearanceToDocument(chatAppearance, false, devPreviewPanels);
		}
		requestAnimationFrame(refreshAllRangeProgress);
	}
}

function getDirtySelectedSlotsSet(): Set<ChatPanelSlot> {
	const set = new Set<ChatPanelSlot>();
	for (const slot of CHAT_PANEL_SLOTS) {
		if (chatSlotSelectionLedger.entries[slot]) {
			set.add(slot);
		}
	}
	return set;
}

function discardDeletedItemEdits() {
	if (!isDev || chatTransformLedger.deletedItemIds.length === 0) return;
	const toDiscard = [...chatTransformLedger.deletedItemIds];
	let nextLedger = chatTransformLedger;
	const nextOverrides = { ...chatAppearance.devItemTransforms };
	let overridesChanged = false;
	for (const itemId of toDiscard) {
		nextLedger = clearChatItemTransformEdit(nextLedger, itemId);
		if (Object.hasOwn(nextOverrides, itemId)) {
			delete nextOverrides[itemId];
			overridesChanged = true;
		}
	}
	chatTransformLedger = nextLedger;
	if (overridesChanged) {
		updateChatSetting("devItemTransforms", nextOverrides);
	}
	keepChatSaveStatusSticky = false;
	chatWallpaperSaveStatus = `已放弃远端已删除项草稿（${toDiscard.join("、")}），其余未提交编辑已保留`;
}

function acceptRemoteConflictValues() {
	if (!isDev || !chatBaseline) return;
	let nextTransformLedger = chatTransformLedger;
	const nextOverrides = { ...chatAppearance.devItemTransforms };
	let overridesChanged = false;
	const baselineById = new Map(
		chatBaseline.wallpapers.items.map((it) => [
			it.id,
			itemToPanelTransform(it),
		]),
	);

	for (const [itemId, conflictList] of Object.entries(
		chatTransformLedger.conflicts,
	)) {
		const baselineItem = chatBaseline.wallpapers.items.find(
			(it) => it.id === itemId,
		);
		const remoteT = baselineById.get(itemId);
		if (!baselineItem || !remoteT) continue;
		const patch: Partial<ChatPanelBgTransform> = {};
		for (const c of conflictList) {
			(patch as Record<string, unknown>)[c.field] = remoteT[c.field];
		}
		nextTransformLedger = recordChatItemTransformEdit(
			nextTransformLedger,
			itemId,
			baselineItem,
			patch,
		);
		const remaining = nextTransformLedger.entries[itemId];
		if (!remaining) {
			if (Object.hasOwn(nextOverrides, itemId)) {
				delete nextOverrides[itemId];
				overridesChanged = true;
			}
		} else {
			nextOverrides[itemId] = {
				...remoteT,
				...remaining.editedFields,
			};
			overridesChanged = true;
		}
	}
	chatTransformLedger = nextTransformLedger;

	let nextSlotLedger = chatSlotSelectionLedger;
	const nextSelected = { ...chatAppearance.selectedWallpapers };
	let selectedChanged = false;
	for (const slot of CHAT_PANEL_SLOTS) {
		const conflict = chatSlotSelectionLedger.conflicts[slot];
		if (!conflict) continue;
		const previewId = chatSlotSelectionLedger.entries[slot]?.previewId;
		if (previewId && devPreviewIds[slot] === previewId) {
			delete nextOverrides[getDevPreviewTransformKey(slot)];
			overridesChanged = true;
			dismissLocalPreviewSlot(slot, previewId, true);
			void clearDevPanelWallpaperPreviewChecked(slot, {
				expectedPreviewIds: { [slot]: previewId },
			});
		}
		nextSlotLedger = clearChatSlotSelectionEdit(nextSlotLedger, slot);
		const remoteDefault = chatBaseline.wallpapers.defaults?.[slot] ?? "";
		if (nextSelected[slot] !== remoteDefault) {
			nextSelected[slot] = remoteDefault;
			selectedChanged = true;
		}
	}
	chatSlotSelectionLedger = nextSlotLedger;

	if (overridesChanged || selectedChanged) {
		chatAppearance = updateChatAppearancePreferences(
			{
				...(selectedChanged ? { selectedWallpapers: nextSelected } : {}),
				...(overridesChanged ? { devItemTransforms: nextOverrides } : {}),
			},
			true,
			{ current: chatAppearance, devPreviewSlots: devPreviewPanels },
		);
		requestAnimationFrame(refreshAllRangeProgress);
	}
	keepChatSaveStatusSticky = false;
	chatWallpaperSaveStatus = "已对冲突项采用远端最新值，其余无冲突编辑已保留";
}

async function selectSlotWallpaper(itemId: string) {
	const slot = activeChatBgSlot;
	if (itemId && !getChatWallpaperItemById(itemId, slot)) return;
	if (isDev) {
		if (!devPreviewPanels[slot] && !chatBaseline) {
			keepChatSaveStatusSticky = true;
			chatWallpaperSaveStatus =
				"⚠️ 配置基线尚未就绪，请等待加载完成或先点击刷新最新配置后再更改槽位";
			return;
		}
		chatPendingEpoch += 1;
		pendingChatUploads = clearPendingChatUploadSlot(pendingChatUploads, slot);
		const prevSelectedId = chatAppearance.selectedWallpapers[slot] ?? "";
		if (
			prevSelectedId &&
			prevSelectedId !== itemId &&
			chatTransformLedger.deletedItemIds.includes(prevSelectedId)
		) {
			chatTransformLedger = clearChatItemTransformEdit(
				chatTransformLedger,
				prevSelectedId,
			);
			if (Object.hasOwn(chatAppearance.devItemTransforms, prevSelectedId)) {
				const cleanedOverrides = { ...chatAppearance.devItemTransforms };
				delete cleanedOverrides[prevSelectedId];
				chatAppearance = updateChatAppearancePreferences(
					{ devItemTransforms: cleanedOverrides },
					true,
					{ current: chatAppearance, devPreviewSlots: devPreviewPanels },
				);
			}
		}
		if (chatBaseline) {
			chatSlotSelectionLedger = recordChatSlotSelectionEdit(
				chatSlotSelectionLedger,
				slot,
				chatBaseline.wallpapers.defaults,
				itemId,
				{ keepEntryEvenIfEqualToBase: isSavingChatWallpapers },
			);
		}
		if (devPreviewPanels[slot]) {
			const expectedId = devPreviewIds[slot] ?? null;
			const clearRes = await clearDevPanelWallpaperPreviewChecked(slot, {
				expectedPreviewIds: { [slot]: expectedId },
			});
			const wasSkippedOrMissingInIdb =
				!clearRes.ok || !clearRes.deletedSlots.includes(slot);
			dismissLocalPreviewSlot(slot, expectedId, wasSkippedOrMissingInIdb);
		}
	}
	const nextSelected = {
		...chatAppearance.selectedWallpapers,
		[slot]: itemId,
	};
	updateChatSetting("selectedWallpapers", nextSelected);
}

function updateActivePanelTransform(patch: Partial<ChatPanelBgTransform>) {
	if (!isDev) return;
	const slot = activeChatBgSlot;
	const isPreview = activeSlotHasDevPreview;
	const targetKey = isPreview
		? getDevPreviewTransformKey(slot)
		: activeSelectedId;
	if (!targetKey) return;
	if (isPreview) {
		previewTransformRevisions[slot] += 1;
	} else {
		if (!chatBaseline) {
			keepChatSaveStatusSticky = true;
			chatWallpaperSaveStatus =
				"⚠️ 配置基线尚未就绪，请等待加载完成或先点击刷新最新配置后再调整参数";
			return;
		}
		const baselineItem = chatBaseline.wallpapers.items.find(
			(it) => it.id === targetKey,
		);
		if (!baselineItem) {
			keepChatSaveStatusSticky = true;
			chatWallpaperSaveStatus =
				"⚠️ 当前条目不在最新配置目录中，请先刷新最新配置或重选图片";
			return;
		}
		chatTransformLedger = recordChatItemTransformEdit(
			chatTransformLedger,
			targetKey,
			baselineItem,
			patch,
			{ keepEntryEvenIfEqualToBase: isSavingChatWallpapers },
		);
		const updatedEntry = chatTransformLedger.entries[targetKey];
		const nextTransforms = { ...chatAppearance.devItemTransforms };
		if (updatedEntry) {
			nextTransforms[targetKey] = {
				...itemToPanelTransform(baselineItem),
				...updatedEntry.editedFields,
			};
		} else {
			delete nextTransforms[targetKey];
		}
		updateChatSetting("devItemTransforms", nextTransforms);
		return;
	}
	const nextTransforms = {
		...chatAppearance.devItemTransforms,
		[targetKey]: {
			...activePanelTransform,
			...patch,
		},
	};
	updateChatSetting("devItemTransforms", nextTransforms);
}

function setActivePanelMode(mode: ChatWallpaperDisplayMode) {
	updateActivePanelTransform({
		mode,
		fit: mode === "sticker" ? "contain" : "cover",
	});
}

function toggleActivePanelBlur() {
	if (activeSlotHasDevPreview) {
		const cur = activePanelTransform;
		if (cur.blurEnabled) {
			updateActivePanelTransform({ blurEnabled: false });
		} else {
			updateActivePanelTransform({
				blurEnabled: true,
				blur: cur.blur > 0 ? cur.blur : DEFAULT_CHAT_PANEL_TRANSFORM.blur,
			});
		}
		return;
	}

	const cur = activePanelTransform;
	if (cur.blurEnabled) {
		updateActivePanelTransform({ blurEnabled: false });
		return;
	}
	// R06 A-3：开启模糊时只参考账本或远端权威基线的 blur，绝不从无基线旧 localStorage 抄出陈旧 blur 覆写远端
	const baselineItem = chatBaseline?.wallpapers.items.find(
		(it) => it.id === activeSelectedId,
	);
	const authoritativeBlur =
		chatTransformLedger.entries[activeSelectedId]?.editedFields.blur ??
		(baselineItem ? itemToPanelTransform(baselineItem).blur : 0);
	if (authoritativeBlur > 0) {
		updateActivePanelTransform({ blurEnabled: true });
	} else {
		updateActivePanelTransform({
			blurEnabled: true,
			blur: DEFAULT_CHAT_PANEL_TRANSFORM.blur,
		});
	}
}

function resetActivePanelTransform() {
	if (!isDev) return;
	const slot = activeChatBgSlot;
	const isPreview = activeSlotHasDevPreview;
	const key = isPreview ? getDevPreviewTransformKey(slot) : activeSelectedId;
	if (!key) return;
	if (isPreview) {
		previewTransformRevisions[slot] += 1;
	} else {
		chatTransformLedger = clearChatItemTransformEdit(chatTransformLedger, key);
	}
	const nextOverrides = { ...chatAppearance.devItemTransforms };
	delete nextOverrides[key];
	updateChatSetting("devItemTransforms", nextOverrides);
}

function resetChatHue() {
	updateChatSetting("chatHue", DEFAULT_CHAT_HUE);
}

async function resetChatBackground() {
	if (isDev && isSavingChatWallpapers) return;
	if (isDev) {
		chatPendingEpoch += 1;
		for (const slot of CHAT_PANEL_SLOTS) {
			previewTransformRevisions[slot] += 1;
		}
		pendingChatUploads = createPendingChatUploadState();
		chatTransformLedger = createChatTransformEditLedger();
		chatSlotSelectionLedger = createChatSlotSelectionLedger();
		if (hasAnyDevPreview) {
			const expectedMap: Partial<Record<ChatPanelSlot, string | null>> = {};
			for (const slot of CHAT_PANEL_SLOTS) {
				if (devPreviewPanels[slot]) {
					expectedMap[slot] = devPreviewIds[slot] ?? null;
				}
			}
			const clearRes = await clearDevPanelWallpaperPreviewChecked(undefined, {
				expectedPreviewIds: expectedMap,
			});
			for (const slot of CHAT_PANEL_SLOTS) {
				if (!Object.hasOwn(expectedMap, slot)) continue;
				const expectedId = expectedMap[slot] ?? null;
				const wasSkippedOrMissing =
					!clearRes.ok || !clearRes.deletedSlots.includes(slot);
				dismissLocalPreviewSlot(slot, expectedId, wasSkippedOrMissing);
			}
		}
	}
	const defaults = getDefaultChatAppearance();
	chatAppearance = updateChatAppearancePreferences(
		{
			chatBgStyle: defaults.chatBgStyle,
			selectedWallpapers: { ...defaults.selectedWallpapers },
			devItemTransforms: {},
		},
		true,
		{ current: chatAppearance, devPreviewSlots: {} },
	);
	requestAnimationFrame(refreshAllRangeProgress);
}

function blobToDataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result || ""));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

function clearChatSaveStatusTimer() {
	if (chatSaveStatusTimer !== null) {
		clearTimeout(chatSaveStatusTimer);
		chatSaveStatusTimer = null;
	}
}

function clearHueSaveStatusTimer() {
	if (hueSaveStatusTimer !== null) {
		clearTimeout(hueSaveStatusTimer);
		hueSaveStatusTimer = null;
	}
}

async function refreshDevChatBaseline(userInitiated = false) {
	if (!isDev || isRefreshingChatBaseline || isSavingChatWallpapers) return;
	isRefreshingChatBaseline = true;
	clearChatSaveStatusTimer();
	try {
		const prevBaseline = chatBaseline;
		const res = await fetchDevChatWallpapersBaseline();
		if (!res.ok) {
			if (userInitiated) {
				chatNeedsRefresh = true;
				chatWallpaperSaveStatus = `⚠️ ${res.error}`;
			}
			return;
		}
		chatBaseline = res.baseline;
		chatNeedsRefresh = false;
		setRuntimeChatWallpaperCatalog(res.baseline.wallpapers);
		chatCatalog = res.baseline.wallpapers;
		window.dispatchEvent(
			new CustomEvent("chat-wallpapers-catalog-change", {
				detail: res.baseline.wallpapers,
			}),
		);
		const ledgerReconciled = reconcileChatTransformLedgerOnRefresh(
			chatTransformLedger,
			res.baseline.wallpapers,
		);
		chatTransformLedger = ledgerReconciled.ledger;
		const slotReconciled = reconcileChatSlotSelectionLedgerOnRefresh(
			chatSlotSelectionLedger,
			res.baseline.wallpapers,
			prevBaseline
				? {
						base: prevBaseline.wallpapers,
						ids: devPreviewIds,
						pending: pendingChatUploads,
					}
				: undefined,
		);
		chatSlotSelectionLedger = slotReconciled.ledger;

		const nextOverrides = { ...chatAppearance.devItemTransforms };
		let overridesChanged = false;
		for (const itemId of ledgerReconciled.convergedItemIds) {
			if (Object.hasOwn(nextOverrides, itemId)) {
				delete nextOverrides[itemId];
				overridesChanged = true;
			}
		}
		for (const [itemId, mergedPreview] of Object.entries(
			ledgerReconciled.previewTransformsByItemId,
		)) {
			nextOverrides[itemId] = mergedPreview;
			overridesChanged = true;
		}
		const dirtySlotsNow = getDirtySelectedSlotsSet();
		const reconciled = reconcileSelectedWallpapersOnRefresh({
			prevBaseline,
			nextBaseline: res.baseline,
			currentSelected: chatAppearance.selectedWallpapers,
			dirtySelectedSlots: dirtySlotsNow,
			pendingState: pendingChatUploads,
			userInitiated,
		});
		if (reconciled.changed || overridesChanged) {
			chatAppearance = updateChatAppearancePreferences(
				{
					...(reconciled.changed
						? { selectedWallpapers: reconciled.selectedWallpapers }
						: {}),
					...(overridesChanged ? { devItemTransforms: nextOverrides } : {}),
				},
				true,
				{ current: chatAppearance, devPreviewSlots: devPreviewPanels },
			);
		}
		if (userInitiated) {
			const diff = reconcileChatRefreshWithLocalEdits({
				latestWallpapers: res.baseline.wallpapers,
				selectedWallpapers: chatAppearance.selectedWallpapers,
				transformEditLedger: chatTransformLedger,
				slotSelectionLedger: chatSlotSelectionLedger,
				pendingState: pendingChatUploads,
			});
			const conflictLabels = [
				...diff.fieldConflicts.map((c) => `${c.itemId}.${c.field}`),
				...diff.slotConflicts.map((c) => `defaults.${c.slot}`),
			];
			const deletedLabels = [
				...diff.deletedSelectedSlots,
				...diff.deletedEditedItemIds,
			];
			if (conflictLabels.length > 0 && deletedLabels.length > 0) {
				keepChatSaveStatusSticky = true;
				chatWallpaperSaveStatus = `⚠️ 已刷新最新配置；存在并发冲突（${conflictLabels.join("、")}）及远端已删除项（${deletedLabels.join("、")}），请调整、采纳远端或放弃已删除草稿后再保存`;
			} else if (conflictLabels.length > 0) {
				keepChatSaveStatusSticky = true;
				chatWallpaperSaveStatus = `⚠️ 已刷新最新配置；远端也修改了相同配置（${conflictLabels.join("、")}），本地草稿已保留，请重新调整/点选覆盖或点击采用远端最新值`;
			} else if (deletedLabels.length > 0) {
				keepChatSaveStatusSticky = true;
				chatWallpaperSaveStatus = `⚠️ 已刷新最新配置；远端已删除项（${deletedLabels.join("、")}），请重选或点击放弃已删除项草稿后再保存`;
			} else {
				keepChatSaveStatusSticky = false;
				chatWallpaperSaveStatus = "🔄 已刷新最新配置，未提交编辑已保留";
			}
		}
	} finally {
		isRefreshingChatBaseline = false;
	}
}

async function refreshDevHueBaseline(userInitiated = false) {
	if (!isDev || isRefreshingHueBaseline || isSavingConfig) return;
	isRefreshingHueBaseline = true;
	clearHueSaveStatusTimer();
	try {
		const res = await fetchDevHuePresetsBaseline();
		if (!res.ok) {
			if (userInitiated) {
				hueNeedsRefresh = true;
				saveStatusMessage = `⚠️ ${res.error}`;
			}
			return;
		}
		hueBaseline = res.baseline;
		hueNeedsRefresh = false;
		if (userInitiated) {
			saveStatusMessage = "🔄 已刷新最新色相配置，当前调色草稿已保留";
		}
	} finally {
		isRefreshingHueBaseline = false;
	}
}

async function handleClearAllDevPreviews() {
	if (isSavingChatWallpapers) return;
	chatPendingEpoch += 1;
	pendingChatUploads = createPendingChatUploadState();
	const expectedMap: Partial<Record<ChatPanelSlot, string | null>> = {};
	for (const slot of CHAT_PANEL_SLOTS) {
		if (devPreviewPanels[slot]) {
			expectedMap[slot] = devPreviewIds[slot] ?? null;
			previewTransformRevisions[slot] += 1;
		}
	}
	if (Object.keys(expectedMap).length === 0) {
		return;
	}
	const clearRes = await clearDevPanelWallpaperPreviewChecked(undefined, {
		expectedPreviewIds: expectedMap,
	});
	for (const slot of CHAT_PANEL_SLOTS) {
		if (!Object.hasOwn(expectedMap, slot)) continue;
		const expectedId = expectedMap[slot] ?? null;
		const wasSkippedOrMissing =
			!clearRes.ok || !clearRes.deletedSlots.includes(slot);
		dismissLocalPreviewSlot(slot, expectedId, wasSkippedOrMissing);
	}
}

async function saveChatWallpapersToRepo() {
	if (!isDev || isSavingChatWallpapers || isRefreshingChatBaseline) return;
	isSavingChatWallpapers = true;
	keepChatSaveStatusSticky = false;
	clearChatSaveStatusTimer();
	chatWallpaperSaveStatus = "保存中...";
	const submittedFieldRevisions =
		snapshotChatTransformEditRevisions(chatTransformLedger);
	const submittedSlotSelectionRevisions = snapshotChatSlotSelectionRevisions(
		chatSlotSelectionLedger,
	);
	const submittedPreviewPanels = { ...devPreviewPanels };
	const submittedPreviewIds = { ...devPreviewIds };
	const submittedPreviewTransformRevisions = { ...previewTransformRevisions };
	const submittedAppearance = chatAppearance;
	const ledgerSnapshot = chatTransformLedger;
	const slotLedgerSnapshot = chatSlotSelectionLedger;
	try {
		const outcome = await executeSaveChatWallpapers({
			baseline: chatBaseline,
			devPreviewPanels: submittedPreviewPanels,
			devPreviewIds: submittedPreviewIds,
			selectedWallpapers: chatAppearance.selectedWallpapers,
			slotSelectionLedger: slotLedgerSnapshot,
			transformEditLedger: ledgerSnapshot,
			pendingState: pendingChatUploads,
			getPreviewBlob: getDevPanelWallpaperBlobChecked,
			blobToDataUrl,
			resolvePreviewTransform: (slot) =>
				resolveSlotEffectiveTransform(slot, submittedAppearance, true),
			clearPreviewSlot: async (slot, expectedPreviewId) => {
				ownClearingPreviewIds[slot] = expectedPreviewId;
				try {
					return await clearDevPanelWallpaperPreviewChecked(slot, {
						expectedPreviewIds: { [slot]: expectedPreviewId },
					});
				} finally {
					if (ownClearingPreviewIds[slot] === expectedPreviewId) {
						delete ownClearingPreviewIds[slot];
					}
				}
			},
		});

		if (!outcome.ok) {
			const nextPending = createPendingChatUploadState();
			for (const slot of CHAT_PANEL_SLOTS) {
				if (devPreviewIds[slot] === submittedPreviewIds[slot]) {
					const item = outcome.pendingState.uploadedItems[slot];
					const upPid = outcome.pendingState.uploadedPreviewIds[slot];
					if (item && upPid) {
						nextPending.uploadedItems[slot] = { ...item };
						nextPending.uploadedPreviewIds[slot] = upPid;
					}
					const retryId = outcome.pendingState.retryUploadIds[slot];
					const retryPid = outcome.pendingState.retryPreviewIds[slot];
					if (retryId && retryPid) {
						nextPending.retryUploadIds[slot] = retryId;
						nextPending.retryPreviewIds[slot] = retryPid;
					}
				}
			}
			pendingChatUploads = nextPending;
			chatNeedsRefresh =
				outcome.kind === "conflict" ||
				outcome.kind === "missing-baseline" ||
				outcome.kind === "network-or-timeout";
			keepChatSaveStatusSticky = true;
			chatWallpaperSaveStatus = `⚠️ ${outcome.error}`;
			return;
		}

		// 成功落盘：保留本页在途期间已替换的新预览暂留项，清除已提交槽位的旧暂留项
		const remainingPending = createPendingChatUploadState();
		for (const slot of CHAT_PANEL_SLOTS) {
			const curPid = devPreviewIds[slot];
			if (curPid !== undefined && curPid !== submittedPreviewIds[slot]) {
				const item = pendingChatUploads.uploadedItems[slot];
				const upPid = pendingChatUploads.uploadedPreviewIds[slot];
				if (item && upPid) {
					remainingPending.uploadedItems[slot] = { ...item };
					remainingPending.uploadedPreviewIds[slot] = upPid;
				}
				const retryId = pendingChatUploads.retryUploadIds[slot];
				const retryPid = pendingChatUploads.retryPreviewIds[slot];
				if (retryId && retryPid) {
					remainingPending.retryUploadIds[slot] = retryId;
					remainingPending.retryPreviewIds[slot] = retryPid;
				}
			}
		}
		pendingChatUploads = remainingPending;

		chatBaseline = {
			version: outcome.version,
			wallpapers: outcome.wallpapers,
		};
		chatNeedsRefresh = false;

		// 1. 先按版本号清理本次已确认提交的字段编辑与槽位选择
		const ackedTransformLedger = acknowledgeCommittedChatTransformEdits(
			chatTransformLedger,
			submittedFieldRevisions,
			outcome.wallpapers,
		);
		const ackedSlotLedger = acknowledgeCommittedChatSlotSelections(
			chatSlotSelectionLedger,
			submittedSlotSelectionRevisions,
			outcome.wallpapers,
		);

		// 2. R06 A-1 (P0)：保存成功推进基线（含 merged:true）后，立即对所有剩余未提交编辑与槽位选择执行统一三路对账，
		// 彻底杜绝在途新增编辑在下一次保存时静默覆盖他方已合并的修改
		const postSaveTransformReconciled = reconcileChatTransformLedgerOnRefresh(
			ackedTransformLedger,
			outcome.wallpapers,
		);
		chatTransformLedger = postSaveTransformReconciled.ledger;
		const postSaveSlotReconciled = reconcileChatSlotSelectionLedgerOnRefresh(
			ackedSlotLedger,
			outcome.wallpapers,
		);
		chatSlotSelectionLedger = postSaveSlotReconciled.ledger;

		setRuntimeChatWallpaperCatalog(outcome.wallpapers);
		chatCatalog = outcome.wallpapers;
		window.dispatchEvent(
			new CustomEvent("chat-wallpapers-catalog-change", {
				detail: outcome.wallpapers,
			}),
		);

		const committedById = new Map(
			outcome.wallpapers.items.map((it) => [it.id, itemToPanelTransform(it)]),
		);
		const nextOverrides = { ...chatAppearance.devItemTransforms };
		for (const itemId of Object.keys(submittedFieldRevisions)) {
			const remainingEntry = chatTransformLedger.entries[itemId];
			if (!remainingEntry) {
				delete nextOverrides[itemId];
			} else {
				const baseT = committedById.get(itemId);
				if (baseT) {
					nextOverrides[itemId] = {
						...baseT,
						...remainingEntry.editedFields,
					};
				}
			}
		}
		for (const itemId of postSaveTransformReconciled.convergedItemIds) {
			delete nextOverrides[itemId];
		}
		for (const [itemId, mergedPreview] of Object.entries(
			postSaveTransformReconciled.previewTransformsByItemId,
		)) {
			nextOverrides[itemId] = mergedPreview;
		}

		// 3. R06 B-1c：绝不回扫共享 IDB 吸纳他页预览！逐槽仅清理本页已提交的旧 previewId；
		// 若被本页自己在途替换为新图则保留新图；若因他页替换 IDB 被 CAS 跳过，仅退出本页旧图 A 展示而不碰他页 IDB
		const warningSlots = new Set(outcome.cleanupWarnings.map((w) => w.slot));
		const skippedSlotsSet = new Set(outcome.skippedCleanupSlots);
		const preservedOwnNewPreviewSlots: ChatPanelSlot[] = [];

		for (const binding of outcome.committedPreviewBindings) {
			const { slot, previewId } = binding;
			const previewKey = getDevPreviewTransformKey(slot);
			if (warningSlots.has(slot)) {
				continue;
			}
			const curPid = devPreviewIds[slot];
			const stillHoldingSubmittedInThisTab = curPid === previewId;
			const alreadyClearedInThisTab = curPid === undefined;
			if (stillHoldingSubmittedInThisTab) {
				dismissLocalPreviewSlot(slot, previewId, skippedSlotsSet.has(slot));
			}
			if (stillHoldingSubmittedInThisTab || alreadyClearedInThisTab) {
				// 确认后预览键退场，期间新增的调整归到刚登记的正式图片。
				const item = outcome.wallpapers.items.find(
					(it) => it.id === outcome.nextSelected[slot] && it.slot === slot,
				);
				if (
					item &&
					previewTransformRevisions[slot] !==
						submittedPreviewTransformRevisions[slot]
				) {
					const latest = resolveSlotEffectiveTransform(
						slot,
						chatAppearance,
						true,
					);
					chatTransformLedger = promotePreviewTransform(
						chatTransformLedger,
						item,
						latest,
						nextOverrides,
					);
				} else {
					delete nextOverrides[previewKey];
				}
			} else {
				// 本页自己在途换成了新图（curPid !== previewId && curPid !== undefined）
				preservedOwnNewPreviewSlots.push(slot);
			}
		}

		// 4. R06 A-6：逐槽回刷权威 defaults，未在途重新改选的槽位（含本次刚保存成功的新图槽与他页合并槽）
		// 直接回刷服务端 outcome.nextSelected[slot]，仅保留本页在途新改选槽位的选择
		const nextSelectedToApply: Record<ChatPanelSlot, string> = {
			...outcome.nextSelected,
		};
		for (const slot of CHAT_PANEL_SLOTS) {
			const pendingSlotEdit = chatSlotSelectionLedger.entries[slot];
			if (pendingSlotEdit && !pendingSlotEdit.previewId) {
				nextSelectedToApply[slot] = pendingSlotEdit.selectedItemId;
			}
		}

		chatAppearance = updateChatAppearancePreferences(
			{
				selectedWallpapers: nextSelectedToApply,
				devItemTransforms: nextOverrides,
			},
			true,
			{
				current: chatAppearance,
				devPreviewSlots: devPreviewPanels,
			},
		);

		const postSaveConflictLabels = [
			...postSaveTransformReconciled.fieldConflicts.map(
				(c) => `${c.itemId}.${c.field}`,
			),
			...postSaveSlotReconciled.slotConflicts.map((c) => `defaults.${c.slot}`),
		];
		const postSaveDeletedLabels =
			postSaveTransformReconciled.deletedEditedItemIds;

		if (outcome.cleanupWarnings.length > 0) {
			const warnSummary = outcome.cleanupWarnings
				.map((w) => `${w.slot}(${w.error})`)
				.join("；");
			keepChatSaveStatusSticky = true;
			chatWallpaperSaveStatus = `⚠️ 配置已保存到仓库，但本地预览清理失败：${warnSummary}，请稍后手动清除预览`;
		} else if (
			postSaveConflictLabels.length > 0 ||
			postSaveDeletedLabels.length > 0
		) {
			keepChatSaveStatusSticky = true;
			const parts: string[] = [];
			if (postSaveConflictLabels.length > 0) {
				parts.push(
					`在途编辑与合并结果存在冲突（${postSaveConflictLabels.join("、")}）`,
				);
			}
			if (postSaveDeletedLabels.length > 0) {
				parts.push(`远端已删除项（${postSaveDeletedLabels.join("、")}）`);
			}
			chatWallpaperSaveStatus = `⚠️ 本次提交已保存，但${parts.join("且")}，请确认冲突后再继续保存`;
		} else if (preservedOwnNewPreviewSlots.length > 0) {
			keepChatSaveStatusSticky = false;
			chatWallpaperSaveStatus =
				"✅ 配置已保存到仓库（保存期间替换的新预览已保留）";
		} else {
			keepChatSaveStatusSticky = false;
			chatWallpaperSaveStatus = outcome.merged
				? "✅ 已无冲突合并并保存到仓库配置"
				: "✅ 已保存到仓库配置";
		}
	} catch (err) {
		console.error("saveChatWallpapersToRepo error:", err);
		chatNeedsRefresh = true;
		keepChatSaveStatusSticky = true;
		chatWallpaperSaveStatus =
			"⚠️ 保存失败或状态未确认，未提交修改已保留，请先刷新最新配置核对";
	} finally {
		isSavingChatWallpapers = false;
		if (!chatNeedsRefresh && !keepChatSaveStatusSticky) {
			clearChatSaveStatusTimer();
			chatSaveStatusTimer = setTimeout(() => {
				chatSaveStatusTimer = null;
				if (!chatNeedsRefresh && !keepChatSaveStatusSticky) {
					chatWallpaperSaveStatus = "";
				}
			}, 3500);
		}
	}
}

function resetChatLayout() {
	const defaults = getDefaultChatAppearance();
	chatAppearance = updateChatAppearancePreferences(
		{
			chatFontSize: defaults.chatFontSize,
			chatDensity: defaults.chatDensity,
		},
		true,
		{ current: chatAppearance, devPreviewSlots: devPreviewPanels },
	);
	updateChatThemePreset(DEFAULT_CHAT_THEME_PRESET);
	updateChatLayoutPreset(DEFAULT_CHAT_LAYOUT_PRESET);
}

function toggleChatDensity() {
	updateChatSetting(
		"chatDensity",
		chatAppearance.chatDensity === "compact" ? "comfortable" : "compact",
	);
}

async function handlePickDevPanelWallpaper(slot: ChatPanelSlot, e: Event) {
	const input = e.currentTarget as HTMLInputElement;
	const file = input.files?.[0];
	input.value = "";
	if (isSavingChatWallpapers || !file?.type.startsWith("image/")) return;
	chatPendingEpoch += 1;
	previewTransformRevisions[slot] += 1;
	pendingChatUploads = clearPendingChatUploadSlot(pendingChatUploads, slot);
	try {
		await saveDevPanelWallpaperPreview(slot, file);
	} catch (err) {
		clearChatSaveStatusTimer();
		keepChatSaveStatusSticky = true;
		chatWallpaperSaveStatus = `⚠️ ${err instanceof Error ? err.message : "保存本地预览失败"}`;
	}
}

function parseWallpaperOptions(): {
	desktop: WallpaperOption[];
	mobile: WallpaperOption[];
} {
	const cleanName = (src: string) => {
		const file = src.split("/").pop() || src;
		return file.replace(/\.[^.]+$/, "");
	};

	const desktop: WallpaperOption[] = [];
	const mobile: WallpaperOption[] = [];

	const bgSrc = backgroundWallpaper.src;
	if (typeof bgSrc === "object" && bgSrc !== null && !Array.isArray(bgSrc)) {
		const dt = Array.isArray(bgSrc.desktop)
			? bgSrc.desktop
			: typeof bgSrc.desktop === "string"
				? [bgSrc.desktop]
				: [];
		dt.forEach((src, index) => {
			desktop.push({
				id: `dt-${index}`,
				src,
				name: cleanName(src),
				device: "desktop",
				index,
			});
		});

		const mb = Array.isArray(bgSrc.mobile)
			? bgSrc.mobile
			: typeof bgSrc.mobile === "string"
				? [bgSrc.mobile]
				: [];
		mb.forEach((src, index) => {
			mobile.push({
				id: `mb-${index}`,
				src,
				name: cleanName(src),
				device: "mobile",
				index,
			});
		});
	} else if (Array.isArray(bgSrc)) {
		bgSrc.forEach((src, index) => {
			desktop.push({
				id: `bg-${index}`,
				src,
				name: cleanName(src),
				device: "desktop",
				index,
			});
		});
	} else if (typeof bgSrc === "string") {
		desktop.push({
			id: "bg-0",
			src: bgSrc,
			name: cleanName(bgSrc),
			device: "desktop",
			index: 0,
		});
	}

	return { desktop, mobile };
}

let currentWallpaperList = $derived.by(() => {
	if (isMobileViewport) {
		return wallpaperOptions.mobile.length > 0
			? wallpaperOptions.mobile
			: wallpaperOptions.desktop;
	}
	return wallpaperOptions.desktop.length > 0
		? wallpaperOptions.desktop
		: wallpaperOptions.mobile;
});

let selectedWallpaperName = $derived.by(() => {
	const found = currentWallpaperList.find(
		(w) => w.src === selectedWallpaperSrc,
	);
	if (found) return found.name;
	const clean = selectedWallpaperSrc.split("/").pop() || "";
	return clean.replace(/\.[^.]+$/, "") || "当前壁纸";
});

function getWallpaperHue(src: string): number {
	const preset = getPresetHueForWallpaper(src);
	if (typeof preset === "number") return preset;
	// 若暂无预设，先沿用当前已生效的主题色相，绝不强行跳回默认色产生闪烁
	return typeof hue === "number" ? hue : defaultHue;
}

function applyPreviewHueToDocument(nextHue: number) {
	if (typeof document === "undefined") return;
	document.documentElement.style.setProperty("--hue", String(nextHue));
}

function beginDevHuePreview() {
	if (isDevHuePreviewActive) return;
	const rawStoredHue = safeGetStorageItem("hue");
	const parsedStored =
		rawStoredHue && rawStoredHue !== "165"
			? Number.parseInt(rawStoredHue, 10)
			: Number.NaN;
	savedHueBeforePreview = Number.isFinite(parsedStored)
		? parsedStored
		: getHue();
	isDevHuePreviewActive = true;
}

function exitDevHuePreviewWithoutRestore(restoreWallpaper = false) {
	const wasPreviewing = isDevHuePreviewActive || savedHueBeforePreview !== null;
	isDevHuePreviewActive = false;
	savedHueBeforePreview = null;
	userPinnedSelection = false;
	if (restoreWallpaper && wasPreviewing && typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent("switchWallpaper", {
				detail: { restoreBlogDefault: true, immediate: true },
			}),
		);
	}
}

function isWorkspacePageActive(): boolean {
	if (isChatPage) return true;
	if (typeof document === "undefined") return false;
	const root = document.documentElement;
	return (
		root.hasAttribute("data-chat-page") ||
		root.getAttribute("data-scroll-owner") === "workspace"
	);
}

function restoreHueFromPreview(restoreWallpaper = true) {
	if (!isDevHuePreviewActive && savedHueBeforePreview === null) return;
	const restoreTarget = savedHueBeforePreview;
	isDevHuePreviewActive = false;
	savedHueBeforePreview = null;
	userPinnedSelection = false;
	// 切入聊天工作区后仅清理本地预览标志，严禁回写 --hue 覆写聊天室隔离色或派发 switchWallpaper
	if (isWorkspacePageActive()) {
		return;
	}
	if (typeof restoreTarget === "number" && Number.isFinite(restoreTarget)) {
		suppressHuePersistOnce = true;
		hue = restoreTarget;
		applyPreviewHueToDocument(restoreTarget);
		requestAnimationFrame(refreshAllRangeProgress);
	}
	if (restoreWallpaper && typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent("switchWallpaper", {
				detail: { restoreBlogDefault: true, immediate: true },
			}),
		);
	}
}

function selectWallpaper(wp: WallpaperOption) {
	if (isSavingConfig) return;
	beginDevHuePreview();
	selectedWallpaperSrc = wp.src;
	userPinnedSelection = true;
	const preset = getPresetHueForWallpaper(wp.src);
	if (typeof preset === "number") {
		// 仅在开发调色面板内临时预览该壁纸预设色，绝不调用 setHue() 写入 localStorage 篡改正式用户主题色
		hue = preset;
		applyPreviewHueToDocument(preset);
	}
	// 若该壁纸暂无预设，先保持当前色相不闪烁，等待壁纸节点就绪提取或由用户手动调色

	// 明确标记 previewOnly: true：仅在流萤开发调色面板内临时预览指定壁纸色相，绝不篡改正式站点主题或壁纸偏好
	window.dispatchEvent(
		new CustomEvent("switchWallpaper", {
			detail: { index: wp.index, src: wp.src, previewOnly: true },
		}),
	);
	requestAnimationFrame(refreshAllRangeProgress);
}

function switchThemeHueMode(mode: ThemeHueMode) {
	if (isDevHuePreviewActive && mode !== "preset") {
		exitDevHuePreviewWithoutRestore(true);
	}
	themeHueMode = mode;
	setThemeHueMode(mode);
	followWallpaperHue = mode !== "custom";

	if (mode === "custom") {
		const storedCustom = safeGetStorageItem("customHue");
		const targetHue = storedCustom
			? Number.parseInt(storedCustom, 10)
			: defaultHue;
		hue = targetHue;
		setHue(targetHue);
		requestAnimationFrame(refreshAllRangeProgress);
	} else if (mode === "auto") {
		const img = getActiveWallpaperImg();
		if (img) {
			extractDominantHue(img).then((extractedHue) => {
				hue = extractedHue;
				setHue(extractedHue);
				requestAnimationFrame(refreshAllRangeProgress);
			});
		}
	} else if (mode === "preset") {
		const targetSrc = selectedWallpaperSrc || activeWallpaperSrc;
		if (targetSrc) {
			const preset = getPresetHueForWallpaper(targetSrc);
			if (typeof preset === "number") {
				hue = preset;
				setHue(preset);
			} else {
				const img = getActiveWallpaperImg();
				if (img) {
					extractDominantHue(img).then((extractedHue) => {
						hue = extractedHue;
						setHue(extractedHue);
					});
				}
			}
		}
		requestAnimationFrame(refreshAllRangeProgress);
	}
}

function handleHueInput() {
	if (themeHueMode === "auto") {
		switchThemeHueMode("custom");
	} else if (isDev && themeHueMode === "preset") {
		beginDevHuePreview();
		applyPreviewHueToDocument(hue);
	}
}

function getCurrentWallpaperIndex(): number {
	if (!currentWallpaperList.length) return 0;
	if (!selectedWallpaperSrc) return 0;
	const idx = currentWallpaperList.findIndex(
		(w) =>
			w.src === selectedWallpaperSrc ||
			(selectedWallpaperSrc && w.src.endsWith(selectedWallpaperSrc)) ||
			selectedWallpaperSrc?.endsWith(w.src),
	);
	return idx >= 0 ? idx : 0;
}

function prevWallpaper() {
	if (isSavingConfig) return;
	if (currentWallpaperList.length <= 1) return;
	const currentIdx = getCurrentWallpaperIndex();
	const prevIdx =
		(currentIdx - 1 + currentWallpaperList.length) %
		currentWallpaperList.length;
	selectWallpaper(currentWallpaperList[prevIdx]);
}

function nextWallpaper() {
	if (isSavingConfig) return;
	if (currentWallpaperList.length <= 1) return;
	const currentIdx = getCurrentWallpaperIndex();
	const nextIdx = (currentIdx + 1) % currentWallpaperList.length;
	selectWallpaper(currentWallpaperList[nextIdx]);
}

async function savePresetsToProject() {
	if (isSavingConfig || isRefreshingHueBaseline) return;
	isSavingConfig = true;
	clearHueSaveStatusTimer();
	saveStatusMessage = "保存中...";

	try {
		const targetHue = hue; // 严格锁定当前所调的色相，保存期间绝不接受任何外部事件篡改！
		const targetSrc =
			selectedWallpaperSrc ||
			activeWallpaperSrc ||
			currentWallpaperList[0]?.src ||
			"";

		const outcome = await executeSaveWallpaperHuePresets({
			targetSrc,
			targetHue,
			baseline: hueBaseline,
			normalizeWallpaperKey,
		});

		if (outcome.ok) {
			hueBaseline = {
				version: outcome.version,
				presets: outcome.presets,
			};
			hueNeedsRefresh = false;
			if (targetSrc && typeof targetHue === "number") {
				saveWallpaperPresetHue(targetSrc, targetHue);
				wallpaperPresets = getWallpaperHuePresets();
				exitDevHuePreviewWithoutRestore(false);
				hue = targetHue;
				setHue(targetHue);
			}
			saveStatusMessage = outcome.merged
				? "✅ 已无冲突合并并写入项目文件"
				: "✅ 保存成功！已写入项目文件";
			return;
		}

		if (
			outcome.kind === "conflict" ||
			outcome.kind === "missing-baseline" ||
			outcome.kind === "network-or-timeout"
		) {
			hueNeedsRefresh = true;
		}
		saveStatusMessage = `⚠️ ${outcome.error}`;
	} catch (e) {
		console.error("Save presets error:", e);
		hueNeedsRefresh = true;
		saveStatusMessage = "⚠️ 保存遇到问题，状态未确认，请先刷新最新配置核对";
	} finally {
		isSavingConfig = false;
		if (!hueNeedsRefresh) {
			clearHueSaveStatusTimer();
			hueSaveStatusTimer = setTimeout(() => {
				hueSaveStatusTimer = null;
				if (!hueNeedsRefresh) saveStatusMessage = "";
			}, 3000);
		}
	}
}

async function copyPresetsCode() {
	try {
		const allPresets: Record<string, number> = {
			...(backgroundWallpaper.wallpaperHuePresets || {}),
			...wallpaperPresets,
		};
		const targetHue = hue;
		const targetSrc =
			selectedWallpaperSrc ||
			activeWallpaperSrc ||
			currentWallpaperList[0]?.src ||
			"";
		if (targetSrc && typeof targetHue === "number") {
			const clean = normalizeWallpaperKey(targetSrc);
			const filename = clean.split("/").pop() || "";
			const nameWithoutExt = filename.replace(/\.[^.]+$/, "");
			allPresets[nameWithoutExt] = targetHue;
			allPresets[filename] = targetHue;
			allPresets[clean] = targetHue;
			saveWallpaperPresetHue(targetSrc, targetHue);
			wallpaperPresets = getWallpaperHuePresets();
		}

		const lines = Object.entries(allPresets).map(
			([k, v]) => `\t\t"${k}": ${v},`,
		);
		const code = `\twallpaperHuePresets: {\n${lines.join("\n")}\n\t},`;

		await navigator.clipboard.writeText(code);
		saveStatusMessage = "📋 配置代码已复制到剪贴板";
	} catch (e) {
		console.error("Copy presets code error:", e);
		saveStatusMessage = "⚠️ 复制失败";
	} finally {
		setTimeout(() => {
			saveStatusMessage = "";
		}, 3000);
	}
}
let wallpaperMode: WALLPAPER_MODE = $state(backgroundWallpaper.mode);
const defaultWallpaperMode = backgroundWallpaper.mode;
let fullscreenLayout: FullscreenWallpaperLayout = $state(
	getDefaultFullscreenLayout(),
);
const defaultFullscreenLayout = getDefaultFullscreenLayout();
let currentLayout: "list" | "grid" = $state("list");
const defaultLayout = siteConfig.postListLayout.defaultMode;
const mobileDefaultLayout =
	siteConfig.postListLayout.mobileDefaultMode || defaultLayout;
let mounted = $state(false);
let isSmallScreen = $state(
	typeof window !== "undefined" ? window.innerWidth < 1200 : false,
);
let isMobileWidth = $state(
	typeof window !== "undefined" ? window.innerWidth < 780 : false,
);
let isSwitching = $state(false);
let wavesEnabled = $state(true);
const defaultWavesEnabled = getDefaultWavesEnabled();
let gradientEnabled = $state(true);
const defaultGradientEnabled = getDefaultGradientEnabled();
let bannerTitleEnabled = $state(true);
const defaultBannerTitleEnabled = getDefaultBannerTitleEnabled();
let bannerCarouselEnabled = $state(true);
const defaultBannerCarouselEnabled = getDefaultBannerCarouselEnabled();
let sakuraEnabled = $state(true);
const defaultSakuraEnabled = getDefaultSakuraEnabled();
let overlayOpacity = $state(getDefaultOverlayOpacity());
const defaultOverlayOpacity = getDefaultOverlayOpacity();
let overlayBlur = $state(getDefaultOverlayBlur());
const defaultOverlayBlur = getDefaultOverlayBlur();
let overlayCardOpacity = $state(getDefaultOverlayCardOpacity());
const defaultOverlayCardOpacity = getDefaultOverlayCardOpacity();
const defaultCardBorderEnabled = getDefaultCardBorderEnabled();
let cardBorderEnabled = $state(defaultCardBorderEnabled);
const defaultCardFollowThemeEnabled = getDefaultCardFollowThemeEnabled();
let cardFollowThemeEnabled = $state(defaultCardFollowThemeEnabled);

const isWallpaperSwitchable = displaySettingsConfig.wallpaperModeSwitchable;
const isFullscreenLayoutSwitchable = $derived(
	displaySettingsConfig.fullscreenLayoutSwitchable &&
		wallpaperMode === WALLPAPER_FULLSCREEN,
);
const allowLayoutSwitch = displaySettingsConfig.layoutSwitchable;
let effectiveDefaultLayout = $derived(
	isMobileWidth ? mobileDefaultLayout : defaultLayout,
);
const showThemeColor = displaySettingsConfig.themeColorSwitchable;
const isWavesSwitchable = displaySettingsConfig.wavesSwitchable;
const isGradientSwitchable = displaySettingsConfig.gradientSwitchable;
// 检查是否启用横幅标题配置（功能开关，非用户切换开关）
const isBannerTitleEnabled =
	backgroundWallpaper.common?.homeText?.enable ?? false;
const isBannerTitleSwitchable =
	isBannerTitleEnabled && displaySettingsConfig.bannerTitleSwitchable;
const isBannerCarouselSwitchable =
	displaySettingsConfig.bannerCarouselSwitchable;
const isSakuraSwitchable = displaySettingsConfig.sakuraSwitchable;
const isCardBorderSwitchable = displaySettingsConfig.cardBorderSwitchable;
const isCardFollowThemeSwitchable =
	displaySettingsConfig.cardFollowThemeSwitchable;
// 是否有任何横幅设置可显示（后续添加新设置时在此处添加条件）
const hasBannerSettings =
	isWavesSwitchable ||
	isGradientSwitchable ||
	isBannerTitleSwitchable ||
	isBannerCarouselSwitchable;
const overlaySwitchableConfig = displaySettingsConfig.overlaySwitchable;
const isOverlaySettingsSwitchable =
	typeof overlaySwitchableConfig === "boolean" ? overlaySwitchableConfig : true;
const isOverlayOpacitySwitchable =
	typeof overlaySwitchableConfig === "boolean"
		? overlaySwitchableConfig
		: (overlaySwitchableConfig.opacity ?? false);
const isOverlayBlurSwitchable =
	typeof overlaySwitchableConfig === "boolean"
		? overlaySwitchableConfig
		: (overlaySwitchableConfig.blur ?? false);
const isOverlayCardOpacitySwitchable =
	typeof overlaySwitchableConfig === "boolean"
		? overlaySwitchableConfig
		: (overlaySwitchableConfig.cardOpacity ?? false);
const hasOverlaySettings =
	isOverlaySettingsSwitchable &&
	(isOverlayOpacitySwitchable ||
		isOverlayBlurSwitchable ||
		isOverlayCardOpacitySwitchable);
// 全屏壁纸模式的模糊渐变是否启用（按当前设备读取 fullscreen.blurRamp 配置，未配置默认开启）
const isFullscreenBlurRampEnabled = $derived.by(() => {
	const enable = backgroundWallpaper.fullscreen?.blurRamp?.enable;
	if (typeof enable === "boolean") return enable;
	if (!enable) return true;
	return isMobileViewport ? enable.mobile : enable.desktop;
});
let overlaySettingsIsDefault = $derived(
	(!isOverlayOpacitySwitchable || overlayOpacity === defaultOverlayOpacity) &&
		(!isOverlayBlurSwitchable || overlayBlur === defaultOverlayBlur) &&
		(!isOverlayCardOpacitySwitchable ||
			overlayCardOpacity === defaultOverlayCardOpacity),
);
// 横幅设置是否全部为默认值（用于控制恢复默认按钮的显隐）
let bannerSettingsIsDefault = $derived(
	(!isBannerTitleSwitchable ||
		bannerTitleEnabled === defaultBannerTitleEnabled) &&
		(!isWavesSwitchable || wavesEnabled === defaultWavesEnabled) &&
		(!isGradientSwitchable || gradientEnabled === defaultGradientEnabled) &&
		(!isBannerCarouselSwitchable ||
			bannerCarouselEnabled === defaultBannerCarouselEnabled),
);
let cardSettingsIsDefault = $derived(
	(!isCardBorderSwitchable || cardBorderEnabled === defaultCardBorderEnabled) &&
		(!isCardFollowThemeSwitchable ||
			cardFollowThemeEnabled === defaultCardFollowThemeEnabled),
);

const hasAnyContent = $derived(
	isChatPage ||
		showThemeColor ||
		isWallpaperSwitchable ||
		isFullscreenLayoutSwitchable ||
		allowLayoutSwitch ||
		hasBannerSettings ||
		hasOverlaySettings ||
		isSakuraSwitchable,
);

// --- Tab visibility ---
const hasAppearanceTab = $derived(
	isChatPage ||
		showThemeColor ||
		allowLayoutSwitch ||
		isCardBorderSwitchable ||
		isCardFollowThemeSwitchable,
);
const hasWallpaperTab = $derived(
	!isChatPage &&
		(isWallpaperSwitchable ||
			isFullscreenLayoutSwitchable ||
			((wallpaperMode === WALLPAPER_OVERLAY ||
				wallpaperMode === WALLPAPER_FULLSCREEN) &&
				hasOverlaySettings) ||
			((wallpaperMode === WALLPAPER_BANNER ||
				wallpaperMode === WALLPAPER_FULLSCREEN) &&
				hasBannerSettings)),
);
const hasEffectsTab = $derived(isSakuraSwitchable);

let visibleTabs = $derived.by(() => {
	const tabs: { key: TabKey; icon: string; label: string }[] = [];
	if (hasAppearanceTab)
		tabs.push({
			key: "appearance",
			icon: "material-symbols:palette",
			label: i18n(I18nKey.settingsTabAppearance),
		});
	if (hasWallpaperTab)
		tabs.push({
			key: "wallpaper",
			icon: "material-symbols:wallpaper",
			label: i18n(I18nKey.settingsTabWallpaper),
		});
	if (hasEffectsTab)
		tabs.push({
			key: "effects",
			icon: "mdi:flower-poppy",
			label: i18n(I18nKey.settingsTabEffects),
		});
	tabs.push({
		key: "developer",
		icon: "material-symbols:build-outline",
		label: i18n(I18nKey.settingsTabDeveloper),
	});
	return tabs;
});

let showTabBar = $derived(visibleTabs.length > 1);
let activeTab = $state<TabKey>("appearance");

// Auto-switch active tab if it becomes invisible
$effect(() => {
	if (!visibleTabs.find((t) => t.key === activeTab) && visibleTabs.length > 0) {
		activeTab = visibleTabs[0].key;
	}
});

// Auto-switch to wallpaper tab when entering overlay/fullscreen mode (skip on chat page)
$effect(() => {
	if (
		!isChatPage &&
		(wallpaperMode === WALLPAPER_OVERLAY ||
			wallpaperMode === WALLPAPER_FULLSCREEN) &&
		hasOverlaySettings
	) {
		activeTab = "wallpaper";
	}
});

let overlaySliderItems = $derived<OverlaySliderItem[]>([
	{
		key: "opacity",
		// 全屏壁纸模式不需要背景透明度，隐藏该滑块（仍显示模糊与卡片透明度）
		enabled:
			isOverlayOpacitySwitchable && wallpaperMode !== WALLPAPER_FULLSCREEN,
		label: i18n(I18nKey.overlayOpacity),
		displayValue: `${Math.round(overlayOpacity * 100)}%`,
		ariaLabel: i18n(I18nKey.overlayOpacity),
		min: 20,
		max: 100,
		step: 1,
		value: Math.round(overlayOpacity * 100),
		onValueChange: (value) => {
			overlayOpacity = value / 100;
		},
	},
	{
		key: "blur",
		// 全屏壁纸模式关闭模糊渐变时隐藏模糊滑块（overlay 模式不受影响）
		enabled:
			isOverlayBlurSwitchable &&
			!(wallpaperMode === WALLPAPER_FULLSCREEN && !isFullscreenBlurRampEnabled),
		label: i18n(I18nKey.overlayBlur),
		displayValue: `${overlayBlur.toFixed(1)}px`,
		ariaLabel: i18n(I18nKey.overlayBlur),
		min: 0,
		max: 20,
		step: 0.5,
		value: overlayBlur,
		onValueChange: (value) => {
			overlayBlur = value;
		},
	},
	{
		key: "cardOpacity",
		enabled: isOverlayCardOpacitySwitchable,
		label: i18n(I18nKey.overlayCardOpacity),
		displayValue: `${Math.round(overlayCardOpacity * 100)}%`,
		ariaLabel: i18n(I18nKey.overlayCardOpacity),
		min: 20,
		max: 100,
		step: 1,
		value: Math.round(overlayCardOpacity * 100),
		onValueChange: (value) => {
			overlayCardOpacity = value / 100;
		},
	},
]);
// 当前模式下是否有任何 overlay 滑块实际可见（模糊滑块可能因关闭模糊渐变而隐藏）
let hasVisibleOverlaySlider = $derived(
	overlaySliderItems.some((item) => item.enabled),
);

let isHueDefault = $derived.by(() => {
	// 预设模式（preset）与跟随壁纸模式（auto）下，颜色由壁纸及其默认预设管理，不应触发或显示顶部的恢复默认值按钮
	if (themeHueMode !== "custom") return true;

	// 自定义模式下：只有当用户手动设置的自定义色相不等于系统兜底默认值 355 时，才激活并展示恢复默认按钮
	const storedCustom = safeGetStorageItem("customHue");
	if (storedCustom && Number.parseInt(storedCustom, 10) !== defaultHue) {
		return false;
	}
	return hue === defaultHue;
});

function resetHue() {
	exitDevHuePreviewWithoutRestore(true);
	// 自定义色相重置为兜底默认值 355
	safeSetStorageItem("customHue", String(defaultHue));
	safeSetStorageItem("hue", String(defaultHue));
	hue = defaultHue;
	setHue(defaultHue);
	// 重置后切回“壁纸预设”模式，按壁纸专属预设颜色显示
	switchThemeHueMode("preset");
	requestAnimationFrame(refreshAllRangeProgress);
}

function resetWallpaperMode() {
	wallpaperMode = defaultWallpaperMode;
	setWallpaperMode(defaultWallpaperMode);
}

function resetFullscreenLayout() {
	fullscreenLayout = defaultFullscreenLayout;
	setFullscreenLayout(defaultFullscreenLayout);
}

function switchFullscreenLayout(layout: FullscreenWallpaperLayout) {
	if (fullscreenLayout === layout) return;
	fullscreenLayout = layout;
	setFullscreenLayout(layout);
}

function resetLayout() {
	currentLayout = effectiveDefaultLayout;
	safeRemoveStorageItem("postListLayout");

	// 触发自定义事件，通知页面布局已改变
	const event = new CustomEvent("layoutChange", {
		detail: { layout: effectiveDefaultLayout },
	});
	window.dispatchEvent(event);
}

function resetWavesEnabled() {
	wavesEnabled = defaultWavesEnabled;
	setWavesEnabled(defaultWavesEnabled);
}

function resetGradientEnabled() {
	gradientEnabled = defaultGradientEnabled;
	setGradientEnabled(defaultGradientEnabled);
}

function resetBannerSettings() {
	if (
		isBannerTitleSwitchable &&
		bannerTitleEnabled !== defaultBannerTitleEnabled
	) {
		bannerTitleEnabled = defaultBannerTitleEnabled;
		setBannerTitleEnabled(defaultBannerTitleEnabled);
	}
	if (isWavesSwitchable && wavesEnabled !== defaultWavesEnabled) {
		wavesEnabled = defaultWavesEnabled;
		setWavesEnabled(defaultWavesEnabled);
	}
	if (isGradientSwitchable && gradientEnabled !== defaultGradientEnabled) {
		gradientEnabled = defaultGradientEnabled;
		setGradientEnabled(defaultGradientEnabled);
	}
	if (
		isBannerCarouselSwitchable &&
		bannerCarouselEnabled !== defaultBannerCarouselEnabled
	) {
		bannerCarouselEnabled = defaultBannerCarouselEnabled;
		setBannerCarouselEnabled(defaultBannerCarouselEnabled);
	}
}

function resetOverlaySettings() {
	if (isOverlayOpacitySwitchable && overlayOpacity !== defaultOverlayOpacity) {
		overlayOpacity = defaultOverlayOpacity;
		setOverlayOpacity(defaultOverlayOpacity);
	}
	if (isOverlayBlurSwitchable && overlayBlur !== defaultOverlayBlur) {
		overlayBlur = defaultOverlayBlur;
		setOverlayBlur(defaultOverlayBlur);
	}
	if (
		isOverlayCardOpacitySwitchable &&
		overlayCardOpacity !== defaultOverlayCardOpacity
	) {
		overlayCardOpacity = defaultOverlayCardOpacity;
		setOverlayCardOpacity(defaultOverlayCardOpacity);
	}

	requestAnimationFrame(refreshAllRangeProgress);
}

function toggleWavesEnabled() {
	wavesEnabled = !wavesEnabled;
	setWavesEnabled(wavesEnabled);
}

function toggleGradientEnabled() {
	gradientEnabled = !gradientEnabled;
	setGradientEnabled(gradientEnabled);
}

function toggleBannerTitleEnabled() {
	bannerTitleEnabled = !bannerTitleEnabled;
	setBannerTitleEnabled(bannerTitleEnabled);
}

function toggleBannerCarouselEnabled() {
	bannerCarouselEnabled = !bannerCarouselEnabled;
	setBannerCarouselEnabled(bannerCarouselEnabled);
}

function toggleSakuraEnabled() {
	sakuraEnabled = !sakuraEnabled;
	setSakuraEnabled(sakuraEnabled);
}

function toggleCardBorderEnabled() {
	cardBorderEnabled = !cardBorderEnabled;
	setCardBorderEnabled(cardBorderEnabled);
}

function toggleCardFollowThemeEnabled() {
	cardFollowThemeEnabled = !cardFollowThemeEnabled;
	setCardFollowThemeEnabled(cardFollowThemeEnabled);
}

function resetCardSettings() {
	if (
		isCardBorderSwitchable &&
		cardBorderEnabled !== defaultCardBorderEnabled
	) {
		cardBorderEnabled = defaultCardBorderEnabled;
		setCardBorderEnabled(defaultCardBorderEnabled);
	}
	if (
		isCardFollowThemeSwitchable &&
		cardFollowThemeEnabled !== defaultCardFollowThemeEnabled
	) {
		cardFollowThemeEnabled = defaultCardFollowThemeEnabled;
		setCardFollowThemeEnabled(defaultCardFollowThemeEnabled);
	}
}

function switchWallpaperMode(newMode: WALLPAPER_MODE) {
	wallpaperMode = newMode;
	setWallpaperMode(newMode);
	window.scrollTo({ top: 0 });

	if (newMode === WALLPAPER_OVERLAY || newMode === WALLPAPER_FULLSCREEN) {
		requestAnimationFrame(refreshAllRangeProgress);
	}
}

function checkScreenSize() {
	isSmallScreen = window.innerWidth < 1200;
	isMobileWidth = window.innerWidth < 780;
	isMobileViewport = window.innerWidth < 1024;
	// 低于380px强制网格模式
	if (window.innerWidth < 380 && currentLayout === "list") {
		currentLayout = "grid";
		const event = new CustomEvent("layoutChange", {
			detail: { layout: "grid" },
		});
		window.dispatchEvent(event);
	}
}

function updateRangeProgress(input: HTMLInputElement) {
	const min = Number(input.min || 0);
	const max = Number(input.max || 100);
	const value = Number(input.value || 0);
	const progress = ((value - min) * 100) / (max - min || 1);
	input.style.setProperty(
		"--range-progress",
		`${Math.min(100, Math.max(0, progress))}%`,
	);
}

function refreshAllRangeProgress() {
	const panel = document.getElementById("display-setting");
	if (!panel) return;

	const rangeInputs = Array.from(
		panel.querySelectorAll('input[type="range"]'),
	) as HTMLInputElement[];

	rangeInputs.forEach((input) => {
		updateRangeProgress(input);
	});
}

function switchLayout() {
	if (!mounted || isSwitching) return;

	isSwitching = true;
	currentLayout = currentLayout === "list" ? "grid" : "list";
	safeSetStorageItem("postListLayout", currentLayout);

	// 触发自定义事件，通知页面布局已改变
	const event = new CustomEvent("layoutChange", {
		detail: { layout: currentLayout },
	});
	window.dispatchEvent(event);

	// 动画完成后重置状态
	setTimeout(() => {
		isSwitching = false;
	}, 500);
}

onMount(() => {
	mounted = true;
	checkScreenSize();
	isChatPage = document.documentElement.hasAttribute("data-chat-page");
	chatAppearance = loadChatAppearanceSettings();
	chatThemePreset = readStoredChatThemePreset();
	chatLayoutPreset = readStoredChatLayoutPreset();

	if (isChatPage) {
		applyChatAppearanceToDocument(chatAppearance, false);
		syncChatPresetAttributesToDocument(chatThemePreset, chatLayoutPreset);
		requestAnimationFrame(refreshAllRangeProgress);
	}

	const handleChatPageChange = (event: Event) => {
		const ce = event as CustomEvent<{ isChatPage?: boolean }>;
		const nextIsChat =
			typeof ce.detail?.isChatPage === "boolean"
				? ce.detail.isChatPage
				: document.documentElement.hasAttribute("data-chat-page");
		isChatPage = nextIsChat;
		if (nextIsChat) {
			chatAppearance = loadChatAppearanceSettings();
			chatThemePreset = readStoredChatThemePreset();
			chatLayoutPreset = readStoredChatLayoutPreset();
		} else {
			themeHueMode = getThemeHueMode();
			hue = getHue();
		}
		requestAnimationFrame(refreshAllRangeProgress);
	};

	const handleChatAppearanceSync = (event: Event) => {
		const ce = event as CustomEvent<ChatAppearanceSettings | undefined>;
		chatAppearance = ce.detail
			? { ...ce.detail }
			: loadChatAppearanceSettings();
		requestAnimationFrame(refreshAllRangeProgress);
	};

	const handleChatThemePresetSync = (event: Event) => {
		const ce = event as CustomEvent<{ id?: string } | undefined>;
		chatThemePreset = ce.detail?.id
			? normalizeChatThemePreset(ce.detail.id)
			: readStoredChatThemePreset();
	};

	const handleChatLayoutPresetSync = (event: Event) => {
		const ce = event as CustomEvent<{ id?: string } | undefined>;
		chatLayoutPreset = ce.detail?.id
			? normalizeChatLayoutPreset(ce.detail.id)
			: readStoredChatLayoutPreset();
	};

	const handleDevBgPreviewSync = (event: Event) => {
		if (!isDev) return;
		const ce = event as CustomEvent<{
			slot?: ChatPanelSlot | "all";
			url?: string;
			cleared?: boolean;
			previewId?: string | null;
			localOnly?: boolean;
		}>;
		const evSlot = ce.detail?.slot;
		const hasDetailPreviewId =
			ce.detail !== null &&
			typeof ce.detail === "object" &&
			Object.hasOwn(ce.detail, "previewId");
		const isOwnCommittedClear =
			Boolean(ce.detail?.cleared) &&
			isChatPanelSlot(evSlot) &&
			typeof ce.detail?.previewId === "string" &&
			ownClearingPreviewIds[evSlot] === ce.detail.previewId;

		if (ce.detail?.cleared) {
			if (!isOwnCommittedClear) {
				if (evSlot === "all") {
					chatPendingEpoch += 1;
					pendingChatUploads = createPendingChatUploadState();
				} else if (isChatPanelSlot(evSlot)) {
					chatPendingEpoch += 1;
					previewTransformRevisions[evSlot] += 1;
					pendingChatUploads = clearPendingChatUploadSlot(
						pendingChatUploads,
						evSlot,
					);
				}
			}
			if (evSlot === "all" || !evSlot) {
				devPreviewPanels = {};
				devPreviewIds = {};
			} else if (isChatPanelSlot(evSlot)) {
				removeLocalPreviewSlot(
					evSlot,
					hasDetailPreviewId ? (ce.detail.previewId ?? null) : undefined,
				);
			}
		} else if (isChatPanelSlot(evSlot)) {
			// R06 B-1 & P2-1：严格按单槽事件增量同步，绝不回扫共享 IDB 吸纳其他标签页的预览身份
			chatPendingEpoch += 1;
			previewTransformRevisions[evSlot] += 1;
			pendingChatUploads = clearPendingChatUploadSlot(
				pendingChatUploads,
				evSlot,
			);
			activeChatBgSlot = evSlot;
			setLocalPreviewSlot(
				evSlot,
				ce.detail?.url || "dev-preview",
				typeof ce.detail?.previewId === "string" ? ce.detail.previewId : null,
			);
		}

		if (isChatPage) {
			applyChatAppearanceToDocument(chatAppearance, false, devPreviewPanels);
		}
		requestAnimationFrame(refreshAllRangeProgress);
	};

	if (isDev) {
		void refreshDevHueBaseline(false);
		void refreshDevChatBaseline(false);
		devPreviewInitAborted = false;
		void loadDevPanelWallpaperPreviewMeta().then((metaMap) => {
			if (devPreviewInitAborted) return;
			const nextPanels = { ...devPreviewPanels };
			const nextIds = { ...devPreviewIds };
			let changed = false;
			for (const slot of CHAT_PANEL_SLOTS) {
				// 仅在首次挂载且本页尚未通过事件写入该槽时初始化，绝不覆写较新的本页状态
				if (nextPanels[slot]) continue;
				const meta = metaMap[slot];
				if (meta) {
					nextPanels[slot] = "idb-preview";
					nextIds[slot] = meta.previewId;
					changed = true;
				}
			}
			if (changed) {
				devPreviewPanels = nextPanels;
				devPreviewIds = nextIds;
				if (isChatPage) {
					applyChatAppearanceToDocument(chatAppearance, false, nextPanels);
				}
				requestAnimationFrame(refreshAllRangeProgress);
			}
		});
		window.addEventListener("chat-bg-preview-change", handleDevBgPreviewSync);
	}

	window.addEventListener("chatPageChange", handleChatPageChange);
	window.addEventListener(
		CHAT_APPEARANCE_CHANGE_EVENT,
		handleChatAppearanceSync,
	);
	window.addEventListener(
		CHAT_THEME_PRESET_CHANGE_EVENT,
		handleChatThemePresetSync,
	);
	window.addEventListener(
		CHAT_LAYOUT_PRESET_CHANGE_EVENT,
		handleChatLayoutPresetSync,
	);

	// 从localStorage读取保存的壁纸模式
	wallpaperMode = getStoredWallpaperMode();

	// 从localStorage读取保存的全屏壁纸布局
	fullscreenLayout = getStoredFullscreenLayout();

	// 从localStorage读取水波纹动画状态
	wavesEnabled = getStoredWavesEnabled();

	// 从localStorage读取渐变过渡状态
	gradientEnabled = getStoredGradientEnabled();

	// 从localStorage读取横幅标题状态
	bannerTitleEnabled = getStoredBannerTitleEnabled();

	// 从localStorage读取横幅轮播状态
	bannerCarouselEnabled = getStoredBannerCarouselEnabled();

	// 从localStorage读取樱花特效状态
	sakuraEnabled = getStoredSakuraEnabled();

	// 从localStorage读取卡片样式状态
	cardBorderEnabled = getStoredCardBorderEnabled();
	cardFollowThemeEnabled = getStoredCardFollowThemeEnabled();

	// 从localStorage读取全屏透明设置状态
	overlayOpacity = getStoredOverlayOpacity();
	overlayBlur = getStoredOverlayBlur();
	overlayCardOpacity = getStoredOverlayCardOpacity();

	// 从localStorage读取用户偏好布局
	const savedLayout = safeGetStorageItem("postListLayout");
	if (savedLayout && (savedLayout === "list" || savedLayout === "grid")) {
		currentLayout = savedLayout;
	} else {
		currentLayout =
			window.innerWidth < 780 ? mobileDefaultLayout : defaultLayout;
	}

	// 监听窗口大小变化
	window.addEventListener("resize", checkScreenSize);

	const applySettingsScope = (scope: "site" | "chat") => {
		const domIsChat = document.documentElement.hasAttribute("data-chat-page");
		if (scope === "chat") {
			if (domIsChat) {
				isChatPage = true;
			}
			activeTab = "appearance";
			requestAnimationFrame(refreshAllRangeProgress);
			return;
		}
		isChatPage = domIsChat;
		if (
			!visibleTabs.some((t) => t.key === activeTab) &&
			visibleTabs.length > 0
		) {
			activeTab = visibleTabs[0].key;
		}
		requestAnimationFrame(refreshAllRangeProgress);
	};

	const handleSettingsScope = (event: Event) => {
		const detail = (event as CustomEvent<{ scope?: "site" | "chat" }>).detail;
		if (detail?.scope === "chat" || detail?.scope === "site") {
			applySettingsScope(detail.scope);
		}
	};

	// 仅在面板至少被打开过一次后再挂载聊天壁纸缩略图 <img>，避免 .float-panel-closed 处于视口内导致首屏偷跑请求
	// 同时在面板关闭或 Swup 换页时自动恢复未保存的开发壁纸色相预览
	let panelOpenObserver: MutationObserver | null = null;
	const displaySettingEl = document.getElementById("display-setting");
	const handlePreviewExitOnClose = () => {
		if (isDevHuePreviewActive) {
			restoreHueFromPreview();
		}
	};
	if (displaySettingEl) {
		const initialScope = displaySettingEl.dataset.settingsScope;
		if (initialScope === "chat" || initialScope === "site") {
			applySettingsScope(initialScope);
		}
		if (!displaySettingEl.classList.contains("float-panel-closed")) {
			panelEverOpened = true;
		}
		panelOpenObserver = new MutationObserver(() => {
			if (!displaySettingEl.classList.contains("float-panel-closed")) {
				panelEverOpened = true;
			} else if (isDevHuePreviewActive) {
				restoreHueFromPreview();
			}
		});
		panelOpenObserver.observe(displaySettingEl, {
			attributes: true,
			attributeFilter: ["class"],
		});
		displaySettingEl.addEventListener(
			FLOATING_PANEL_CLOSE_EVENT,
			handlePreviewExitOnClose,
		);
	}

	document.addEventListener("swup:content:replace", handlePreviewExitOnClose);
	window.addEventListener(SITE_SETTINGS_SCOPE_EVENT, handleSettingsScope);

	return () => {
		if (isDevHuePreviewActive) {
			restoreHueFromPreview();
		}
		panelOpenObserver?.disconnect();
		panelOpenObserver = null;
		displaySettingEl?.removeEventListener(
			FLOATING_PANEL_CLOSE_EVENT,
			handlePreviewExitOnClose,
		);
		document.removeEventListener(
			"swup:content:replace",
			handlePreviewExitOnClose,
		);
		window.removeEventListener(SITE_SETTINGS_SCOPE_EVENT, handleSettingsScope);
		if (isDev) {
			devPreviewInitAborted = true;
			clearChatSaveStatusTimer();
			clearHueSaveStatusTimer();
			window.removeEventListener(
				"chat-bg-preview-change",
				handleDevBgPreviewSync,
			);
		}
		window.removeEventListener("chatPageChange", handleChatPageChange);
		window.removeEventListener(
			CHAT_APPEARANCE_CHANGE_EVENT,
			handleChatAppearanceSync,
		);
		window.removeEventListener(
			CHAT_THEME_PRESET_CHANGE_EVENT,
			handleChatThemePresetSync,
		);
		window.removeEventListener(
			CHAT_LAYOUT_PRESET_CHANGE_EVENT,
			handleChatLayoutPresetSync,
		);
		window.removeEventListener("resize", checkScreenSize);
	};
});

// 监听布局变化事件
onMount(() => {
	const handleCustomEvent = (event: Event) => {
		const customEvent = event as CustomEvent<{ layout: "list" | "grid" }>;
		currentLayout = customEvent.detail.layout;
	};

	window.addEventListener("layoutChange", handleCustomEvent);

	return () => {
		window.removeEventListener("layoutChange", handleCustomEvent);
	};
});

onMount(() => {
	const panel = document.getElementById("display-setting");
	if (!panel) return;

	const handleRangeInput = (event: Event) => {
		const target = event.target;
		if (target instanceof HTMLInputElement && target.type === "range") {
			updateRangeProgress(target);
		}
	};

	refreshAllRangeProgress();
	panel.addEventListener("input", handleRangeInput);

	return () => {
		panel.removeEventListener("input", handleRangeInput);
	};
});

onMount(() => {
	const handleWallpaperModeChange = (event: Event) => {
		const customEvent = event as CustomEvent<{ mode: WALLPAPER_MODE }>;
		wallpaperMode = customEvent.detail.mode;
	};

	window.addEventListener("wallpaperModeChange", handleWallpaperModeChange);

	return () => {
		window.removeEventListener(
			"wallpaperModeChange",
			handleWallpaperModeChange,
		);
	};
});

onMount(() => {
	const handleHueChange = (event: Event) => {
		if (isSavingConfig || isChatPage || isDevHuePreviewActive) return; // 正在保存配置、预览调色或位于聊天室隔离页时，不覆盖站点主题色
		const customEvent = event as CustomEvent<{ hue: number }>;
		if (typeof customEvent.detail?.hue === "number") {
			hue = customEvent.detail.hue;
			requestAnimationFrame(refreshAllRangeProgress);
		}
	};
	const handleFollowChange = (event: Event) => {
		const customEvent = event as CustomEvent<{ enable: boolean }>;
		if (typeof customEvent.detail?.enable === "boolean") {
			followWallpaperHue = customEvent.detail.enable;
		}
	};
	const handleModeChange = (event: Event) => {
		const customEvent = event as CustomEvent<{ mode: ThemeHueMode }>;
		if (customEvent.detail?.mode) {
			themeHueMode = customEvent.detail.mode;
		}
	};
	const handlePresetsChange = () => {
		wallpaperPresets = getWallpaperHuePresets();
	};
	const handleWpChange = (event: Event) => {
		const customEvent = event as CustomEvent<{
			img: HTMLImageElement;
			src?: string;
			previewOnly?: boolean;
		}>;
		// 开发预览切换事件绝不篡改正式 activeWallpaperSrc
		if (customEvent.detail?.previewOnly) return;
		if (
			isSavingConfig ||
			isChatPage ||
			document.documentElement.hasAttribute("data-chat-page")
		)
			return; // 正在保存配置或位于聊天室时，不接受外部壁纸切换事件干扰
		const src =
			customEvent.detail?.src ||
			customEvent.detail?.img?.getAttribute("data-wallpaper-src") ||
			customEvent.detail?.img?.currentSrc ||
			"";
		if (src) {
			activeWallpaperSrc = src;
			if (!userPinnedSelection) {
				selectedWallpaperSrc = src;
				if (themeHueMode === "preset") {
					hue = getWallpaperHue(src);
					requestAnimationFrame(refreshAllRangeProgress);
				}
			}
		}
	};

	const handleFormalThemeOrWallpaperChange = () => {
		// 正式切主题或正式换壁纸时立刻作废未保存预览，防止关闭面板将旧主题色相倒灌覆写新主题
		exitDevHuePreviewWithoutRestore(false);
	};

	window.addEventListener("hueChange", handleHueChange);
	window.addEventListener("followWallpaperHueChange", handleFollowChange);
	window.addEventListener("themeHueModeChange", handleModeChange);
	window.addEventListener("wallpaperHuePresetsChange", handlePresetsChange);
	window.addEventListener("wallpaperChange", handleWpChange);
	window.addEventListener(
		HOME_THEME_CHANGE_EVENT,
		handleFormalThemeOrWallpaperChange,
	);
	window.addEventListener(
		SITE_WALLPAPER_CHANGE_EVENT,
		handleFormalThemeOrWallpaperChange,
	);

	// 获取页面当前真实挂载的活跃壁纸
	const currentWp =
		(typeof window !== "undefined"
			? (window as unknown as { __currentWallpaperSrc?: string })
					.__currentWallpaperSrc
			: "") || "";
	if (currentWp) {
		activeWallpaperSrc = currentWp;
		if (!selectedWallpaperSrc) {
			selectedWallpaperSrc = currentWp;
		}
	} else if (!selectedWallpaperSrc && currentWallpaperList.length > 0) {
		selectedWallpaperSrc = currentWallpaperList[0].src;
		activeWallpaperSrc = currentWallpaperList[0].src;
	}

	// 扫描 DOM 补充可能存在的壁纸节点
	const domSlides = document.querySelectorAll<HTMLElement>(
		"#banner-images-container .slide-item, #banner-images-container .banner-image-slot",
	);
	domSlides.forEach((el) => {
		const src = el.getAttribute("data-wallpaper-src");
		if (!src) return;
		const isMobile = el.classList.contains("lg:hidden");
		const targetList = isMobile
			? wallpaperOptions.mobile
			: wallpaperOptions.desktop;
		if (!targetList.some((item) => item.src === src)) {
			const clean = src.split("/").pop() || src;
			targetList.push({
				id: `${isMobile ? "mb" : "dt"}-${targetList.length}`,
				src,
				name: clean.replace(/\.[^.]+$/, ""),
				device: isMobile ? "mobile" : "desktop",
				index: targetList.length,
			});
		}
	});

	return () => {
		window.removeEventListener("hueChange", handleHueChange);
		window.removeEventListener("followWallpaperHueChange", handleFollowChange);
		window.removeEventListener("themeHueModeChange", handleModeChange);
		window.removeEventListener(
			"wallpaperHuePresetsChange",
			handlePresetsChange,
		);
		window.removeEventListener("wallpaperChange", handleWpChange);
		window.removeEventListener(
			HOME_THEME_CHANGE_EVENT,
			handleFormalThemeOrWallpaperChange,
		);
		window.removeEventListener(
			SITE_WALLPAPER_CHANGE_EVENT,
			handleFormalThemeOrWallpaperChange,
		);
	};
});

let isInitialHueEffect = true;
$effect(() => {
	const currentHue = hue;
	const currentMode = themeHueMode;
	if (isInitialHueEffect) {
		isInitialHueEffect = false;
		return;
	}
	if (isChatPage) return;
	if (suppressHuePersistOnce) {
		suppressHuePersistOnce = false;
		return;
	}
	if (currentHue || currentHue === 0) {
		// 开发壁纸预设调色预览期间仅更新文档临时 --hue，严禁调用 setHue() 持久化写入 localStorage
		if (isDevHuePreviewActive || (isDev && currentMode === "preset")) {
			applyPreviewHueToDocument(currentHue);
			return;
		}
		setHue(currentHue);
		if (currentMode === "custom") {
			safeSetStorageItem("customHue", String(currentHue));
		}
	}
});

// 切出外观 Tab 或切入聊天室时，若仍处于未保存的开发色相预览则自动恢复正式色相
$effect(() => {
	if (isDevHuePreviewActive && (activeTab !== "appearance" || isChatPage)) {
		restoreHueFromPreview(!isChatPage);
	}
});

$effect(() => {
	if (wallpaperMode === WALLPAPER_OVERLAY) {
		if (isOverlayOpacitySwitchable) {
			setOverlayOpacity(overlayOpacity);
		}
		if (isOverlayBlurSwitchable) {
			setOverlayBlur(overlayBlur);
		}
		if (isOverlayCardOpacitySwitchable) {
			setOverlayCardOpacity(overlayCardOpacity);
		}
	} else if (wallpaperMode === WALLPAPER_FULLSCREEN) {
		// 全屏壁纸不透明，只应用模糊与卡片透明度
		if (isOverlayBlurSwitchable) {
			setOverlayBlur(overlayBlur);
		}
		if (isOverlayCardOpacitySwitchable) {
			setOverlayCardOpacity(overlayCardOpacity);
		}
	}
});

// Tab 或页面模式切换后刷新滑块进度（overlay / chat 滑块在 DOM 中才生效）
$effect(() => {
	// eslint-disable-next-line @typescript-eslint/no-unused-expressions
	activeTab;
	// eslint-disable-next-line @typescript-eslint/no-unused-expressions
	isChatPage;
	requestAnimationFrame(refreshAllRangeProgress);
});
</script>

{#if hasAnyContent}
<div id="display-setting" class="float-panel float-panel-closed fixed top-18 right-4 z-[145] transition-all w-80 max-w-[calc(100vw-1.5rem)] px-3 pt-0 pb-3 max-h-[calc(100dvh-5.25rem)] overflow-y-auto custom-scrollbar" data-floating-panel data-floating-panel-trigger="display-settings-switch" data-active-scope={isChatPage ? "chat" : "site"} inert aria-hidden="true">
	<!-- Tab Bar -->
	{#if showTabBar}
	<div class="flex gap-1 border-b border-black/5 dark:border-white/10 pt-3 pb-1 mb-3">
		{#each visibleTabs as tab (tab.key)}
			<button
				class="display-settings-tab focus-ring-inset flex-1 flex flex-col items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium transition-colors rounded-lg min-w-0
					{activeTab === tab.key
						? 'bg-(--btn-plain-bg-hover) text-(--primary)'
						: 'text-gray-500 dark:text-gray-400 hover:bg-(--btn-plain-bg-hover) hover:text-gray-700 dark:hover:text-gray-300'}"
				onclick={() => activeTab = tab.key}
			>
				<Icon icon={tab.icon} class="text-[1.5rem] shrink-0"></Icon>
				<span class="truncate">{tab.label}</span>
			</button>
		{/each}
	</div>
	{/if}

	<!-- Appearance Tab: Theme Color + Layout -->
	{#if activeTab === "appearance"}
		{#if isChatPage}
		<!-- 聊天室专属外观设置（与全站外观/壁纸完全隔离，仅对聊天页面生效） -->
		<!-- 1. 聊天背景（三栏独立壁纸 + 透明度/遮罩/模糊 + 纹理质感） -->
		<div>
			<div class="section-title">
				聊天背景
				<button
					aria-label="重置聊天背景"
					class="btn-regular rounded-md active:scale-90"
					class:opacity-0={isChatBgDefault}
					class:pointer-events-none={isChatBgDefault}
					disabled={isChatBgDefault}
					aria-hidden={isChatBgDefault ? "true" : undefined}
					onclick={resetChatBackground}
				>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>

			<div class="space-y-2">
				<div class="grid grid-cols-2 gap-1.5">
					<button
						type="button"
						class="btn-regular rounded-md py-2 px-2 flex items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
						class:opacity-60={chatAppearance.chatBgStyle !== "wallpaper"}
						class:bg-(--btn-regular-bg-hover)={chatAppearance.chatBgStyle === "wallpaper"}
						class:text-(--primary)={chatAppearance.chatBgStyle === "wallpaper"}
						class:font-semibold={chatAppearance.chatBgStyle === "wallpaper"}
						onclick={() => updateChatSetting("chatBgStyle", "wallpaper" satisfies ChatBackgroundStyle)}
					>
						<Icon icon="material-symbols:wallpaper" class="text-[1.1rem] shrink-0"></Icon>
						<span class="truncate">图片壁纸</span>
					</button>
					<button
						type="button"
						class="btn-regular rounded-md py-2 px-2 flex items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
						class:opacity-60={chatAppearance.chatBgStyle !== "solid"}
						class:bg-(--btn-regular-bg-hover)={chatAppearance.chatBgStyle === "solid"}
						class:text-(--primary)={chatAppearance.chatBgStyle === "solid"}
						class:font-semibold={chatAppearance.chatBgStyle === "solid"}
						onclick={() => updateChatSetting("chatBgStyle", "solid" satisfies ChatBackgroundStyle)}
					>
						<Icon icon="material-symbols:hide-image-outline" class="text-[1.1rem] shrink-0"></Icon>
						<span class="truncate">纯净纯色</span>
					</button>
					<button
						type="button"
						class="btn-regular rounded-md py-2 px-2 flex items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
						class:opacity-60={chatAppearance.chatBgStyle !== "dots"}
						class:bg-(--btn-regular-bg-hover)={chatAppearance.chatBgStyle === "dots"}
						class:text-(--primary)={chatAppearance.chatBgStyle === "dots"}
						class:font-semibold={chatAppearance.chatBgStyle === "dots"}
						onclick={() => updateChatSetting("chatBgStyle", "dots" satisfies ChatBackgroundStyle)}
					>
						<svg class="w-[1.1rem] h-[1.1rem] shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
							<circle cx="5" cy="5" r="1.75" />
							<circle cx="12" cy="5" r="1.75" />
							<circle cx="19" cy="5" r="1.75" />
							<circle cx="5" cy="12" r="1.75" />
							<circle cx="12" cy="12" r="1.75" />
							<circle cx="19" cy="12" r="1.75" />
							<circle cx="5" cy="19" r="1.75" />
							<circle cx="12" cy="19" r="1.75" />
							<circle cx="19" cy="19" r="1.75" />
						</svg>
						<span class="truncate">微点纹理</span>
					</button>
					<button
						type="button"
						class="btn-regular rounded-md py-2 px-2 flex items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
						class:opacity-60={chatAppearance.chatBgStyle !== "glow"}
						class:bg-(--btn-regular-bg-hover)={chatAppearance.chatBgStyle === "glow"}
						class:text-(--primary)={chatAppearance.chatBgStyle === "glow"}
						class:font-semibold={chatAppearance.chatBgStyle === "glow"}
						onclick={() => updateChatSetting("chatBgStyle", "glow" satisfies ChatBackgroundStyle)}
					>
						<Icon icon="material-symbols:gradient" class="text-[1.1rem] shrink-0"></Icon>
						<span class="truncate">柔光氛围</span>
					</button>
				</div>

				{#if chatAppearance.chatBgStyle === "wallpaper"}
				<div class="space-y-2">
					<!-- 四栏壁纸选择（线上/本地均可切换图片）与参数调校（仅本地 DEV 可用） -->
					<div class="p-2 rounded-lg bg-black/[0.03] dark:bg-white/[0.04] border border-black/5 dark:border-white/10 space-y-2">
						<div class="flex items-center justify-between gap-2">
							<span class="display-settings-subtitle text-[11px] font-medium text-(--btn-content) opacity-80">
								{isDev ? "四栏壁纸与固定参数（本地可调）" : "各栏壁纸选择"}
							</span>
							{#if isDev && isActivePanelTransformModified && activePresetItem && !activeSlotHasDevPreview}
							<button
								type="button"
								class="text-[10px] px-1.5 py-0.5 rounded bg-(--btn-regular-bg) text-(--primary) hover:bg-(--btn-regular-bg-hover) cursor-pointer"
								onclick={resetActivePanelTransform}
							>
								还原预设
							</button>
							{/if}
						</div>

						<div class="grid grid-cols-4 gap-1">
							{#each CHAT_BG_SLOT_ITEMS as item (item.slot)}
								<button
									type="button"
									class="btn-regular rounded py-1 px-1 text-[11px] font-medium cursor-pointer transition-all truncate"
									class:opacity-65={activeChatBgSlot !== item.slot}
									class:bg-(--btn-regular-bg-hover)={activeChatBgSlot === item.slot}
									class:text-(--primary)={activeChatBgSlot === item.slot}
									class:font-semibold={activeChatBgSlot === item.slot}
									onclick={() => {
										activeChatBgSlot = item.slot;
										requestAnimationFrame(refreshAllRangeProgress);
									}}
								>
									{item.label}{isDev && devPreviewPanels[item.slot] ? " ✓" : ""}
								</button>
							{/each}
						</div>

						<!-- 图片选择器：线上游客与本地开发均可按栏更换图片 -->
						<div class="grid grid-cols-3 gap-1.5">
							<button
								type="button"
								disabled={isExistingItemEditLocked}
								class="rounded-md border p-1.5 flex flex-col items-center justify-center gap-1 min-h-[3.6rem] text-[10px] font-medium cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed
									{!activeSlotHasDevPreview && activeSelectedId === ''
										? 'border-(--primary) bg-(--btn-regular-bg-hover) text-(--primary) font-semibold'
										: 'border-black/10 dark:border-white/10 bg-(--btn-regular-bg) text-(--btn-content) opacity-75 hover:opacity-100'}"
								onclick={() => void selectSlotWallpaper("")}
							>
								<Icon icon="material-symbols:hide-image-outline" class="text-[1rem] shrink-0"></Icon>
								<span class="truncate max-w-full">无图片</span>
							</button>

							{#each activeSlotWallpaperItems as wp (wp.id)}
								{@const isSelected = !activeSlotHasDevPreview && activeSelectedId === wp.id}
								<button
									type="button"
									disabled={isExistingItemEditLocked}
									class="rounded-md border overflow-hidden flex flex-col text-left cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed
										{isSelected
											? 'border-(--primary) ring-1 ring-(--primary) bg-(--btn-regular-bg-hover)'
											: 'border-black/10 dark:border-white/10 bg-(--btn-regular-bg) opacity-85 hover:opacity-100'}"
									onclick={() => void selectSlotWallpaper(wp.id)}
									title={`${wp.name}（${wp.mode === 'sticker' ? '小贴纸' : '大壁纸'}）`}
								>
									<div class="relative w-full aspect-[4/3] bg-black/5 dark:bg-white/5 overflow-hidden">
										{#if panelEverOpened}
											<img
												src={resolveChatWallpaperThumbSrc(wp)}
												alt={wp.name}
												loading="lazy"
												decoding="async"
												class="w-full h-full object-cover"
												onerror={(e) => {
													const img = e.currentTarget as HTMLImageElement;
													if (img.dataset.fallbackApplied) return;
													img.dataset.fallbackApplied = "1";
													img.src = wp.src;
												}}
											/>
										{/if}
										<span class="display-settings-wallpaper-type absolute bottom-0.5 right-0.5 px-1 py-px rounded text-[9px] leading-tight bg-black/60 text-white">
											{wp.mode === "sticker" ? "贴纸" : "壁纸"}
										</span>
									</div>
								<span class="display-settings-wallpaper-name px-1 py-0.5 text-[10px] truncate w-full text-(--btn-content) {isSelected ? 'text-(--primary) font-semibold' : ''}">
										{wp.name}
									</span>
								</button>
							{/each}
						</div>

						{#if isDev && (activeSlotHasDevPreview || activePresetItem)}
						<div class="pt-1.5 border-t border-black/5 dark:border-white/10 space-y-2">
							<div class="flex items-center justify-between gap-2 text-[11px] text-(--btn-content) opacity-80">
								<span class="truncate">
									参数调校：{activeSlotHasDevPreview ? "本地拖拽预览图" : activePresetItem?.name}
								</span>
								<span class="text-[10px] text-(--primary) shrink-0">
									{isExistingItemEditLocked ? "配置基线加载中…" : "仅本地可改"}
								</span>
							</div>

							<div class="grid grid-cols-2 gap-1">
								<button
									type="button"
									disabled={isExistingItemEditLocked}
									class="btn-regular rounded py-1 px-1.5 text-[11px] font-medium cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
									class:opacity-65={activePanelTransform.mode !== "wallpaper"}
									class:bg-(--btn-regular-bg-hover)={activePanelTransform.mode === "wallpaper"}
									class:text-(--primary)={activePanelTransform.mode === "wallpaper"}
									class:font-semibold={activePanelTransform.mode === "wallpaper"}
									onclick={() => setActivePanelMode("wallpaper")}
								>
									大壁纸（铺满）
								</button>
								<button
									type="button"
									disabled={isExistingItemEditLocked}
									class="btn-regular rounded py-1 px-1.5 text-[11px] font-medium cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
									class:opacity-65={activePanelTransform.mode !== "sticker"}
									class:bg-(--btn-regular-bg-hover)={activePanelTransform.mode === "sticker"}
									class:text-(--primary)={activePanelTransform.mode === "sticker"}
									class:font-semibold={activePanelTransform.mode === "sticker"}
									onclick={() => setActivePanelMode("sticker")}
								>
									小贴纸（越界裁剪）
								</button>
							</div>

							<div class="rounded-md bg-(--btn-regular-bg) p-2">
								<div class="flex items-center justify-between mb-1">
									<span class="text-xs font-medium text-(--btn-content) opacity-80">不透明度</span>
									<span class="text-xs text-(--btn-content)">{Math.round(activePanelTransform.opacity * 100)}%</span>
								</div>
								<input
									aria-label="当前区域壁纸不透明度"
									type="range"
									min="5"
									max="100"
									step="1"
									disabled={isExistingItemEditLocked}
									value={Math.round(activePanelTransform.opacity * 100)}
									oninput={(e) => updateActivePanelTransform({ opacity: Number((e.currentTarget as HTMLInputElement).value) / 100 })}
									class="slider w-full overlay-slider disabled:opacity-50"
								/>
							</div>

							<div class="rounded-md bg-(--btn-regular-bg) p-2">
								<div class="flex items-center justify-between mb-1">
									<span class="text-xs font-medium text-(--btn-content) opacity-80">图片缩放</span>
									<span class="text-xs text-(--btn-content)">{Math.round(activePanelTransform.scale * 100)}%</span>
								</div>
								<input
									aria-label="当前区域图片缩放"
									type="range"
									min="15"
									max="350"
									step="1"
									disabled={isExistingItemEditLocked}
									value={Math.round(activePanelTransform.scale * 100)}
									oninput={(e) => updateActivePanelTransform({ scale: Number((e.currentTarget as HTMLInputElement).value) / 100 })}
									class="slider w-full overlay-slider disabled:opacity-50"
								/>
							</div>

							<div class="grid grid-cols-2 gap-1.5">
								<div class="rounded-md bg-(--btn-regular-bg) p-2">
									<div class="flex items-center justify-between mb-1">
										<span class="text-[11px] font-medium text-(--btn-content) opacity-80">水平偏移</span>
										<span class="text-[11px] text-(--btn-content)">{activePanelTransform.offsetX > 0 ? `+${activePanelTransform.offsetX}%` : `${activePanelTransform.offsetX}%`}</span>
									</div>
									<input
										aria-label="当前区域图片水平偏移"
										type="range"
										min="-200"
										max="200"
										step="1"
										disabled={isExistingItemEditLocked}
										value={activePanelTransform.offsetX}
										oninput={(e) => updateActivePanelTransform({ offsetX: Number((e.currentTarget as HTMLInputElement).value) })}
										class="slider w-full overlay-slider disabled:opacity-50"
									/>
								</div>

								<div class="rounded-md bg-(--btn-regular-bg) p-2">
									<div class="flex items-center justify-between mb-1">
										<span class="text-[11px] font-medium text-(--btn-content) opacity-80">垂直偏移</span>
										<span class="text-[11px] text-(--btn-content)">{activePanelTransform.offsetY > 0 ? `+${activePanelTransform.offsetY}%` : `${activePanelTransform.offsetY}%`}</span>
									</div>
									<input
										aria-label="当前区域图片垂直偏移"
										type="range"
										min="-200"
										max="200"
										step="1"
										disabled={isExistingItemEditLocked}
										value={activePanelTransform.offsetY}
										oninput={(e) => updateActivePanelTransform({ offsetY: Number((e.currentTarget as HTMLInputElement).value) })}
										class="slider w-full overlay-slider disabled:opacity-50"
									/>
								</div>
							</div>

							<button
								type="button"
								disabled={isExistingItemEditLocked}
								class="w-full btn-regular rounded-md py-1.5 px-2.5 flex items-center gap-2 text-left active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
								class:bg-(--btn-regular-bg-hover)={activePanelTransform.blurEnabled}
								onclick={toggleActivePanelBlur}
							>
								<span class="text-xs font-medium text-(--btn-content) flex-1">高斯模糊</span>
								<span class="text-[11px] text-(--btn-content) opacity-70">{activePanelTransform.blurEnabled ? `${activePanelTransform.blur.toFixed(1)}px` : "关闭"}</span>
								<div
									class="w-8 h-4 rounded-full transition-all duration-200 relative shrink-0"
									class:bg-(--primary)={activePanelTransform.blurEnabled}
									class:bg-(--btn-regular-bg-active)={!activePanelTransform.blurEnabled}
								>
									<div
										class="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-all duration-200"
										class:left-0.5={!activePanelTransform.blurEnabled}
										class:left-[18px]={activePanelTransform.blurEnabled}
									></div>
								</div>
							</button>

							{#if activePanelTransform.blurEnabled}
							<div class="rounded-md bg-(--btn-regular-bg) p-2">
								<div class="flex items-center justify-between mb-1">
									<span class="text-[11px] font-medium text-(--btn-content) opacity-80">模糊程度</span>
									<span class="text-[11px] text-(--btn-content)">{activePanelTransform.blur.toFixed(1)}px</span>
								</div>
								<input
									aria-label="当前区域高斯模糊程度"
									type="range"
									min="0"
									max="30"
									step="0.5"
									disabled={isExistingItemEditLocked}
									value={activePanelTransform.blur}
									oninput={(e) => {
										const val = Number((e.currentTarget as HTMLInputElement).value);
										updateActivePanelTransform({ blur: val, blurEnabled: val > 0 });
									}}
									class="slider w-full overlay-slider disabled:opacity-50"
								/>
							</div>
							{/if}
						</div>
						{/if}

						{#if isDev}
						<div class="space-y-1.5 pt-1.5 border-t border-black/5 dark:border-white/10">
							<div class="flex items-center justify-between gap-2">
								<label class="text-[11px] font-medium text-(--primary) hover:underline cursor-pointer" class:opacity-50={isSavingChatWallpapers}>
									<span>预览新图（{CHAT_BG_SLOT_ITEMS.find((i) => i.slot === activeChatBgSlot)?.label ?? ""}）</span>
									<input type="file" accept="image/*" disabled={isSavingChatWallpapers} class="hidden" onchange={(e) => void handlePickDevPanelWallpaper(activeChatBgSlot, e)} />
								</label>
								{#if hasAnyDevPreview}
								<button
									type="button"
									disabled={isSavingChatWallpapers}
									class="text-[10px] px-1.5 py-0.5 rounded bg-(--btn-regular-bg) text-(--btn-content) hover:text-(--primary) cursor-pointer disabled:opacity-50"
									onclick={() => void handleClearAllDevPreviews()}
								>
									清除预览
								</button>
								{/if}
							</div>
							<div class="flex gap-1.5">
								<button
									type="button"
									disabled={isSavingChatWallpapers || isRefreshingChatBaseline}
									class="flex-1 btn-regular rounded-md py-1.5 px-2.5 text-xs font-medium text-(--primary) hover:bg-(--btn-regular-bg-hover) active:scale-95 transition-all cursor-pointer disabled:opacity-50"
									onclick={() => void saveChatWallpapersToRepo()}
								>
									{isSavingChatWallpapers ? "保存中..." : "💾 保存图片与参数到仓库配置"}
								</button>
								{#if chatNeedsRefresh || !chatBaseline}
								<button
									type="button"
									disabled={isRefreshingChatBaseline || isSavingChatWallpapers}
									class="btn-regular rounded-md py-1.5 px-2 text-[11px] font-medium text-(--btn-content) hover:text-(--primary) cursor-pointer disabled:opacity-50 shrink-0"
									onclick={() => void refreshDevChatBaseline(true)}
								>
									{isRefreshingChatBaseline ? "刷新中..." : "刷新最新配置"}
								</button>
								{/if}
							</div>
							{#if hasDeletedItemLedgerEdits || hasUnresolvedLocalConflicts}
								<div class="flex flex-wrap gap-1.5 justify-center">
									{#if hasDeletedItemLedgerEdits}
										<button
											type="button"
											disabled={isSavingChatWallpapers}
											class="btn-regular rounded px-2 py-1 text-[10px] font-medium text-(--btn-content) hover:text-(--primary) cursor-pointer disabled:opacity-50"
											onclick={discardDeletedItemEdits}
										>
											放弃已删除项草稿
										</button>
									{/if}
									{#if hasUnresolvedLocalConflicts}
										<button
											type="button"
											disabled={isSavingChatWallpapers || !chatBaseline}
											class="btn-regular rounded px-2 py-1 text-[10px] font-medium text-(--btn-content) hover:text-(--primary) cursor-pointer disabled:opacity-50"
											onclick={acceptRemoteConflictValues}
										>
											采用远端最新值
										</button>
									{/if}
								</div>
							{/if}
							{#if chatWallpaperSaveStatus}
								<div class="text-[11px] text-center text-(--primary) font-medium">
									{chatWallpaperSaveStatus}
								</div>
							{/if}
						</div>
						{/if}
					</div>
				</div>
				{/if}
			</div>
		</div>

		<!-- 2. 主题色彩 -->
		<div>
			<div class="section-title">
				{i18n(I18nKey.themeColor)}
				{#if themeRuntime.family === "firefly"}
				<button
					aria-label="重置聊天室主题色为 175"
					class="btn-regular rounded-md active:scale-90"
					class:opacity-0={isChatHueDefault}
					class:pointer-events-none={isChatHueDefault}
					disabled={isChatHueDefault}
					aria-hidden={isChatHueDefault ? "true" : undefined}
					onclick={resetChatHue}
				>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
				<div id="hueValue" class="transition bg-(--btn-regular-bg) rounded-md flex justify-center
				font-bold items-center text-(--btn-content)">
					{chatAppearance.chatHue}
				</div>
				{/if}
			</div>

			{#if themeRuntime.family === "firefly"}
			<div class="text-[11px] text-(--btn-content) opacity-70 mb-2 flex items-center gap-1.5 px-0.5">
				<Icon icon="material-symbols:palette" class="w-3.5 h-3.5 text-(--primary) shrink-0"></Icon>
				<span>仅对聊天室生效（默认绿色 {DEFAULT_CHAT_HUE}）</span>
			</div>

			<div class="hue-slider-shell w-full h-6 px-1 bg-[oklch(0.80_0.10_0)] dark:bg-[oklch(0.70_0.10_0)] rounded-md select-none mb-2">
				<input
					aria-label="聊天室主题色相"
					type="range"
					min="0"
					max="360"
					step="5"
					value={chatAppearance.chatHue}
					oninput={(e) => updateChatSetting("chatHue", Number((e.currentTarget as HTMLInputElement).value))}
					class="slider"
					id="colorSlider"
					style="width: 100%"
				/>
			</div>
			{:else}
			<div class="text-[11px] text-(--btn-content) opacity-75 mb-2 flex items-center gap-1.5 px-0.5">
				<Icon icon="material-symbols:palette" class="w-3.5 h-3.5 text-(--primary) shrink-0"></Icon>
				<span>当前配色自动跟随全站主题，切换至原版流萤可自定义色相</span>
			</div>
			{/if}
		</div>

		<!-- 3. 消息与界面 -->
		<div>
			<div class="section-title">
				消息与界面
				<button
					aria-label="重置消息与界面设置"
					class="btn-regular rounded-md active:scale-90"
					class:opacity-0={isChatLayoutDefault}
					class:pointer-events-none={isChatLayoutDefault}
					disabled={isChatLayoutDefault}
					aria-hidden={isChatLayoutDefault ? "true" : undefined}
					onclick={resetChatLayout}
				>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<div class="space-y-1.5">
				<div class="grid grid-cols-3 gap-1.5">
					<button
						type="button"
						class="btn-regular rounded-md py-1.5 px-2 text-xs font-medium active:scale-95 transition-all cursor-pointer"
						class:opacity-60={chatAppearance.chatFontSize !== "sm"}
						class:bg-(--btn-regular-bg-hover)={chatAppearance.chatFontSize === "sm"}
						class:text-(--primary)={chatAppearance.chatFontSize === "sm"}
						class:font-semibold={chatAppearance.chatFontSize === "sm"}
						onclick={() => updateChatSetting("chatFontSize", "sm" satisfies ChatFontSize)}
					>
						小号字体
					</button>
					<button
						type="button"
						class="btn-regular rounded-md py-1.5 px-2 text-xs font-medium active:scale-95 transition-all cursor-pointer"
						class:opacity-60={chatAppearance.chatFontSize !== "md"}
						class:bg-(--btn-regular-bg-hover)={chatAppearance.chatFontSize === "md"}
						class:text-(--primary)={chatAppearance.chatFontSize === "md"}
						class:font-semibold={chatAppearance.chatFontSize === "md"}
						onclick={() => updateChatSetting("chatFontSize", "md" satisfies ChatFontSize)}
					>
						标准字体
					</button>
					<button
						type="button"
						class="btn-regular rounded-md py-1.5 px-2 text-xs font-medium active:scale-95 transition-all cursor-pointer"
						class:opacity-60={chatAppearance.chatFontSize !== "lg"}
						class:bg-(--btn-regular-bg-hover)={chatAppearance.chatFontSize === "lg"}
						class:text-(--primary)={chatAppearance.chatFontSize === "lg"}
						class:font-semibold={chatAppearance.chatFontSize === "lg"}
						onclick={() => updateChatSetting("chatFontSize", "lg" satisfies ChatFontSize)}
					>
						大号字体
					</button>
				</div>

				<button
					type="button"
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={chatAppearance.chatDensity === "compact"}
					onclick={toggleChatDensity}
				>
					<Icon icon="material-symbols:view-day-outline" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-sm flex-1">紧凑消息排版</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						 class:bg-(--primary)={chatAppearance.chatDensity === "compact"}
						 class:bg-(--btn-regular-bg-active)={chatAppearance.chatDensity !== "compact"}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							 class:left-0.5={chatAppearance.chatDensity !== "compact"}
							 class:left-5={chatAppearance.chatDensity === "compact"}></div>
					</div>
				</button>

				<div class="pt-1 space-y-1.5">
					<div class="text-xs font-medium text-(--content-meta) px-0.5">界面主题风格</div>
					<div class="grid grid-cols-3 gap-1.5">
						{#each chatThemePresets as preset (preset.id)}
							<button
								type="button"
								class="btn-regular rounded-md py-1.5 px-2 text-xs font-medium active:scale-95 transition-all cursor-pointer truncate"
								class:opacity-60={chatThemePreset !== preset.id}
								class:bg-(--btn-regular-bg-hover)={chatThemePreset === preset.id}
								class:text-(--primary)={chatThemePreset === preset.id}
								class:font-semibold={chatThemePreset === preset.id}
								aria-pressed={chatThemePreset === preset.id}
								onclick={() => updateChatThemePreset(preset.id)}
							>
								{preset.label}
							</button>
						{/each}
					</div>
				</div>

				<div class="pt-0.5 space-y-1.5">
					<div class="text-xs font-medium text-(--content-meta) px-0.5">工作台布局</div>
					<div class="grid grid-cols-2 gap-1.5">
						{#each chatLayoutPresets as preset (preset.id)}
							<button
								type="button"
								class="btn-regular rounded-md py-1.5 px-2 text-xs font-medium active:scale-95 transition-all cursor-pointer truncate"
								class:opacity-60={chatLayoutPreset !== preset.id}
								class:bg-(--btn-regular-bg-hover)={chatLayoutPreset === preset.id}
								class:text-(--primary)={chatLayoutPreset === preset.id}
								class:font-semibold={chatLayoutPreset === preset.id}
								aria-pressed={chatLayoutPreset === preset.id}
								onclick={() => updateChatLayoutPreset(preset.id)}
							>
								{preset.label}
							</button>
						{/each}
					</div>
				</div>
			</div>
		</div>
		{:else}
		<!-- Theme Color Section -->
		{#if showThemeColor}
		<div class="">
			<div class="section-title">
				{i18n(I18nKey.themeColor)}
				<button
					aria-label="Reset to Default"
					class="btn-regular rounded-md active:scale-90"
					class:opacity-0={isHueDefault}
					class:pointer-events-none={isHueDefault}
					disabled={isHueDefault}
					aria-hidden={isHueDefault ? "true" : undefined}
					onclick={resetHue}
				>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
				<div id="hueValue" class="transition bg-(--btn-regular-bg) rounded-md flex justify-center
				font-bold items-center text-(--btn-content)">
					{hue}
				</div>
			</div>

			<!-- 3-Mode Selector (壁纸预设 -> 自动识别 -> 自定义) -->
			<div class="grid grid-cols-3 gap-1.5 mb-2">
				<button
					type="button"
					aria-label={i18n(I18nKey.themeColorPreset)}
					class="btn-regular rounded-md py-2 px-1 flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
					class:opacity-60={themeHueMode !== "preset"}
					class:bg-(--btn-regular-bg-hover)={themeHueMode === "preset"}
					class:text-(--primary)={themeHueMode === "preset"}
					class:font-semibold={themeHueMode === "preset"}
					onclick={() => switchThemeHueMode("preset")}
				>
					<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
						<path d="M12 3c-4.97 0-9 4.03-9 9 0 2.12.74 4.07 1.97 5.61L4.35 19.4c-.39.39-.39 1.02 0 1.41.39.39 1.02.39 1.41 0l2.06-2.06C9.28 19.49 10.59 20 12 20c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-5.5 9c-.83 0-1.5-.67-1.5-1.5S5.67 9 6.5 9 8 9.67 8 10.5 7.33 12 6.5 12zm3-4C8.67 8 8 7.33 8 6.5S8.67 5 9.5 5s1.5.67 1.5 1.5S10.33 8 9.5 8zm5 0c-.83 0-1.5-.67-1.5-1.5S13.67 5 14.5 5s1.5.67 1.5 1.5S15.33 8 14.5 8zm3 4c-.83 0-1.5-.67-1.5-1.5S16.67 9 17.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/>
					</svg>
					<span class="truncate">{i18n(I18nKey.themeColorPreset)}</span>
				</button>
				<button
					type="button"
					aria-label={i18n(I18nKey.themeColorAuto)}
					class="btn-regular rounded-md py-2 px-1 flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
					class:opacity-60={themeHueMode !== "auto"}
					class:bg-(--btn-regular-bg-hover)={themeHueMode === "auto"}
					class:text-(--primary)={themeHueMode === "auto"}
					class:font-semibold={themeHueMode === "auto"}
					onclick={() => switchThemeHueMode("auto")}
				>
					<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
						<path d="m19 9 1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25z"/>
					</svg>
					<span class="truncate">{i18n(I18nKey.themeColorAuto)}</span>
				</button>
				<button
					type="button"
					aria-label={i18n(I18nKey.themeColorCustom)}
					class="btn-regular rounded-md py-2 px-1 flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
					class:opacity-60={themeHueMode !== "custom"}
					class:bg-(--btn-regular-bg-hover)={themeHueMode === "custom"}
					class:text-(--primary)={themeHueMode === "custom"}
					class:font-semibold={themeHueMode === "custom"}
					onclick={() => switchThemeHueMode("custom")}
				>
					<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
						<path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/>
					</svg>
					<span class="truncate">{i18n(I18nKey.themeColorCustom)}</span>
				</button>
			</div>

			<!-- 1. 预设模式（preset） -->
			{#if themeHueMode === "preset"}
				{#if isDev}
				<!-- 本地开发模式：壁纸预设完整配置面板（滑块内置在盒子内部，和谐一体） -->
				<div class="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/5 dark:border-white/10 flex flex-col gap-2 mb-2 transition-colors">
					<!-- 顶栏：自适应显示当前视口端类型与壁纸总数 -->
					<div class="flex items-center justify-between px-0.5">
						<span class="text-[11px] font-medium text-(--btn-content) opacity-70">
							{isMobileViewport ? "移动端壁纸" : "桌面端壁纸"}
						</span>
						<span class="text-[10px] text-(--primary) font-mono font-medium">
							共 {currentWallpaperList.length} 张
						</span>
					</div>

					<!-- 紧凑轮播控制条：淡色主题色背景 -->
					<div class="flex items-center gap-1.5 p-1 rounded-lg bg-(--btn-regular-bg) text-(--btn-content) border border-black/5 dark:border-white/5 shadow-2xs">
						<button
							type="button"
							class="w-7 h-7 rounded-md flex items-center justify-center text-(--btn-content) hover:bg-(--btn-regular-bg-hover) active:scale-90 transition-all cursor-pointer disabled:opacity-30 shrink-0"
							onclick={prevWallpaper}
							disabled={currentWallpaperList.length <= 1}
							title="上一张壁纸"
						>
							<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
								<polyline points="15 18 9 12 15 6"></polyline>
							</svg>
						</button>

						<div class="flex-1 min-w-0 text-center px-1">
							<div class="text-xs font-semibold text-(--primary) truncate leading-tight" title={selectedWallpaperName}>
								{selectedWallpaperName}
							</div>
							<div class="text-[10px] opacity-70 font-mono leading-none mt-0.5">
								{getCurrentWallpaperIndex() + 1} / {currentWallpaperList.length}
							</div>
						</div>

						<button
							type="button"
							class="w-7 h-7 rounded-md flex items-center justify-center text-(--btn-content) hover:bg-(--btn-regular-bg-hover) active:scale-90 transition-all cursor-pointer disabled:opacity-30 shrink-0"
							onclick={nextWallpaper}
							disabled={currentWallpaperList.length <= 1}
							title="下一张壁纸"
						>
							<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
								<polyline points="9 18 15 12 9 6"></polyline>
							</svg>
						</button>
					</div>

					<!-- 调色彩虹滑块（内置在卡片盒子中，专门为当前壁纸挑选色相） -->
					<div class="hue-slider-shell w-full h-6 px-1 bg-[oklch(0.80_0.10_0)] dark:bg-[oklch(0.70_0.10_0)] rounded-md select-none">
						<input aria-label={i18n(I18nKey.themeColor)} type="range" min="0" max="360" bind:value={hue}
							   oninput={handleHueInput}
							   class="slider" id="colorSlider" step="5" style="width: 100%">
					</div>

					<!-- 保存 / 复制 按钮（等宽对称，规范统一标准配色） -->
					<div class="flex gap-2 pt-0.5">
						<button
							type="button"
							class="flex-1 btn-regular rounded-lg py-1.5 px-3 flex items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer disabled:opacity-50"
							class:bg-(--btn-regular-bg-hover)={isSavingConfig}
							class:text-(--primary)={isSavingConfig}
							disabled={isSavingConfig || isRefreshingHueBaseline}
							onclick={savePresetsToProject}
						>
							<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
								<polyline points="17 21 17 13 7 13 7 21"></polyline>
								<polyline points="7 3 7 8 15 8"></polyline>
							</svg>
							<span>{isSavingConfig ? "保存中..." : "保存"}</span>
						</button>
						<button
							type="button"
							class="flex-1 btn-regular rounded-lg py-1.5 px-3 flex items-center justify-center gap-1.5 active:scale-95 transition-all text-xs font-medium cursor-pointer"
							onclick={copyPresetsCode}
							title="复制配置代码"
						>
							<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
								<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
							</svg>
							<span>复制</span>
						</button>
						{#if hueNeedsRefresh || !hueBaseline}
						<button
							type="button"
							disabled={isRefreshingHueBaseline || isSavingConfig}
							class="btn-regular rounded-lg py-1.5 px-2.5 text-[11px] font-medium text-(--btn-content) hover:text-(--primary) cursor-pointer disabled:opacity-50 shrink-0"
							onclick={() => void refreshDevHueBaseline(true)}
						>
							{isRefreshingHueBaseline ? "刷新中..." : "刷新最新配置"}
						</button>
						{/if}
					</div>

					<!-- 状态提示 -->
					{#if saveStatusMessage}
					<div class="text-[11px] px-2 py-1 rounded-md text-center transition-all bg-(--btn-plain-bg-hover) text-(--primary) font-medium">
						{saveStatusMessage}
					</div>
					{/if}
				</div>
				{:else}
				<!-- 正常访客/生产环境模式：纯净显示提示，不显示任何滑块与编辑控件 -->
				<div class="text-[11px] text-(--btn-content) opacity-70 mb-2 flex items-center gap-1.5 px-0.5">
					<svg class="w-3.5 h-3.5 text-(--primary) shrink-0" viewBox="0 0 24 24" fill="currentColor">
						<path d="M12 3c-4.97 0-9 4.03-9 9 0 2.12.74 4.07 1.97 5.61L4.35 19.4c-.39.39-.39 1.02 0 1.41.39.39 1.02.39 1.41 0l2.06-2.06C9.28 19.49 10.59 20 12 20c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-5.5 9c-.83 0-1.5-.67-1.5-1.5S5.67 9 6.5 9 8 9.67 8 10.5 7.33 12 6.5 12zm3-4C8.67 8 8 7.33 8 6.5S8.67 5 9.5 5s1.5.67 1.5 1.5S10.33 8 9.5 8zm5 0c-.83 0-1.5-.67-1.5-1.5S13.67 5 14.5 5s1.5.67 1.5 1.5S15.33 8 14.5 8zm3 4c-.83 0-1.5-.67-1.5-1.5S16.67 9 17.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/>
					</svg>
					<span>已启用壁纸专属预设色，切换壁纸时自动匹配</span>
				</div>
				{/if}
			<!-- 2. 自动识别模式（auto）：纯自动计算，不提供也不显示调色滑块 -->
			{:else if themeHueMode === "auto"}
				<div class="text-[11px] text-(--btn-content) opacity-70 mb-2 flex items-center gap-1.5 px-0.5">
					<svg class="w-3.5 h-3.5 text-(--primary) shrink-0" viewBox="0 0 24 24" fill="currentColor">
						<path d="m19 9 1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25z"/>
					</svg>
					<span>自动识别当前壁纸并提取色调</span>
				</div>
			<!-- 3. 自定义模式（custom）：用户自由设定色相，展示彩虹滑块 -->
			{:else if themeHueMode === "custom"}
				<div class="text-[11px] text-(--btn-content) opacity-70 mb-2 flex items-center gap-1.5 px-0.5">
					<svg class="w-3.5 h-3.5 text-(--primary) shrink-0" viewBox="0 0 24 24" fill="currentColor">
						<path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/>
					</svg>
					<span>拖动滑块自由设定全站主题色</span>
				</div>

				<div class="hue-slider-shell w-full h-6 px-1 bg-[oklch(0.80_0.10_0)] dark:bg-[oklch(0.70_0.10_0)] rounded-md select-none mb-2">
					<input aria-label={i18n(I18nKey.themeColor)} type="range" min="0" max="360" bind:value={hue}
						   oninput={handleHueInput}
						   class="slider" id="colorSlider" step="5" style="width: 100%">
				</div>
			{/if}
		</div>
		{/if}

		<!-- Layout Switch Section -->
		{#if allowLayoutSwitch}
		<div class="">
			<div class="section-title">
				{i18n(I18nKey.postListLayout)}
				<button aria-label="Reset to Default" class="btn-regular rounded-md active:scale-90"
						class:opacity-0={currentLayout === effectiveDefaultLayout} class:pointer-events-none={currentLayout === effectiveDefaultLayout}
						disabled={currentLayout === effectiveDefaultLayout} aria-hidden={currentLayout === effectiveDefaultLayout ? "true" : undefined} onclick={resetLayout}>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<div class="flex gap-2">
				<button
					aria-label={i18n(I18nKey.postListLayoutList)}
					class="flex-1 btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={currentLayout !== 'list'}
					class:bg-(--btn-regular-bg-hover)={currentLayout === 'list'}
					disabled={isSwitching}
					onclick={switchLayout}
					title={i18n(I18nKey.postListLayoutList)}
				>
					<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
						<path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h16v2H4z"/>
					</svg>
					<span class="text-xs font-medium">{i18n(I18nKey.postListLayoutList)}</span>
				</button>
				<button
					aria-label={i18n(I18nKey.postListLayoutGrid)}
					class="flex-1 btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={currentLayout !== 'grid'}
					class:bg-(--btn-regular-bg-hover)={currentLayout === 'grid'}
					disabled={isSwitching}
					onclick={switchLayout}
					title={i18n(I18nKey.postListLayoutGrid)}
				>
					<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
						<path d="M3 3h7v7H3V3zm0 11h7v7H3v-7zm11-11h7v7h-7V3zm0 11h7v7h-7v-7z"/>
					</svg>
					<span class="text-xs font-medium">{i18n(I18nKey.postListLayoutGrid)}</span>
				</button>
			</div>
		</div>
		{/if}

		<!-- Card Settings Section -->
		{#if isCardBorderSwitchable || isCardFollowThemeSwitchable}
		<div>
			<div class="section-title">
				{i18n(I18nKey.cardSettings)}
				<button aria-label="Reset to Default" class="btn-regular rounded-md active:scale-90"
						class:opacity-0={cardSettingsIsDefault} class:pointer-events-none={cardSettingsIsDefault}
						disabled={cardSettingsIsDefault} aria-hidden={cardSettingsIsDefault ? "true" : undefined} onclick={resetCardSettings}>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<div class="space-y-1">
				{#if isCardBorderSwitchable}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={cardBorderEnabled}
					onclick={toggleCardBorderEnabled}
				>
					<Icon icon="material-symbols:border-outer-rounded" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-sm flex-1">{i18n(I18nKey.cardBorder)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						 class:bg-(--primary)={cardBorderEnabled}
						 class:bg-(--btn-regular-bg-active)={!cardBorderEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							 class:left-0.5={!cardBorderEnabled}
							 class:left-5={cardBorderEnabled}></div>
					</div>
				</button>
				{/if}
				{#if isCardFollowThemeSwitchable}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={cardFollowThemeEnabled}
					onclick={toggleCardFollowThemeEnabled}
				>
					<Icon icon="material-symbols:palette" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-sm flex-1">{i18n(I18nKey.cardFollowTheme)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						 class:bg-(--primary)={cardFollowThemeEnabled}
						 class:bg-(--btn-regular-bg-active)={!cardFollowThemeEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							 class:left-0.5={!cardFollowThemeEnabled}
							 class:left-5={cardFollowThemeEnabled}></div>
					</div>
				</button>
				{/if}
			</div>
		</div>
		{/if}
		{/if}
	{/if}

	<!-- Wallpaper Tab: Mode + Overlay + Banner Settings -->
	{#if activeTab === "wallpaper"}
		<!-- Wallpaper Mode Section -->
		{#if isWallpaperSwitchable}
		<div>
			<div class="section-title">
				{i18n(I18nKey.wallpaperMode)}
				<button aria-label="Reset to Default" class="btn-regular rounded-md active:scale-90"
						class:opacity-0={wallpaperMode === defaultWallpaperMode} class:pointer-events-none={wallpaperMode === defaultWallpaperMode}
						disabled={wallpaperMode === defaultWallpaperMode} aria-hidden={wallpaperMode === defaultWallpaperMode ? "true" : undefined} onclick={resetWallpaperMode}>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<div class="grid grid-cols-2 gap-2">
				<button
					class="btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_BANNER}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_BANNER}
					onclick={() => switchWallpaperMode(WALLPAPER_BANNER)}
				>
					<Icon icon="material-symbols:image-outline" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-xs font-medium">{i18n(I18nKey.wallpaperBannerMode)}</span>
				</button>
				<button
					class="btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_FULLSCREEN}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_FULLSCREEN}
					onclick={() => switchWallpaperMode(WALLPAPER_FULLSCREEN)}
				>
					<Icon icon="material-symbols:wallpaper" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-xs font-medium">{i18n(I18nKey.wallpaperFullscreenMode)}</span>
				</button>
				<button
					class="btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_OVERLAY}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_OVERLAY}
					onclick={() => switchWallpaperMode(WALLPAPER_OVERLAY)}
				>
					<Icon icon="material-symbols:full-coverage-outline-rounded" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-xs font-medium">{i18n(I18nKey.wallpaperOverlayMode)}</span>
				</button>
				<button
					class="btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_NONE}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_NONE}
					onclick={() => switchWallpaperMode(WALLPAPER_NONE)}
				>
					<Icon icon="material-symbols:hide-image-outline" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-xs font-medium">{i18n(I18nKey.wallpaperNoneMode)}</span>
				</button>
			</div>
		</div>
		{/if}

		<!-- Fullscreen Layout Section -->
		{#if isFullscreenLayoutSwitchable}
		<div>
			<div class="section-title">
				{i18n(I18nKey.fullscreenLayout)}
				<button aria-label="Reset to Default" class="btn-regular rounded-md active:scale-90"
						class:opacity-0={fullscreenLayout === defaultFullscreenLayout} class:pointer-events-none={fullscreenLayout === defaultFullscreenLayout}
						disabled={fullscreenLayout === defaultFullscreenLayout} aria-hidden={fullscreenLayout === defaultFullscreenLayout ? "true" : undefined} onclick={resetFullscreenLayout}>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<div class="grid grid-cols-2 gap-2">
				<button
					class="btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={fullscreenLayout !== "classic"}
					class:bg-(--btn-regular-bg-hover)={fullscreenLayout === "classic"}
					onclick={() => switchFullscreenLayout("classic")}
				>
					<Icon icon="material-symbols:view-day-outline" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-xs font-medium">{i18n(I18nKey.fullscreenClassicLayout)}</span>
				</button>
				<button
					class="btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={fullscreenLayout !== "hero"}
					class:bg-(--btn-regular-bg-hover)={fullscreenLayout === "hero"}
					onclick={() => switchFullscreenLayout("hero")}
				>
					<Icon icon="material-symbols:desktop-landscape-outline-rounded" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-xs font-medium">{i18n(I18nKey.fullscreenHeroLayout)}</span>
				</button>
			</div>
		</div>
		{/if}

		<!-- Overlay Settings Section（全屏壁纸模式也复用 overlay 的透明/模糊/卡片透明度设置） -->
		{#if (wallpaperMode === WALLPAPER_OVERLAY || (wallpaperMode === WALLPAPER_FULLSCREEN && fullscreenLayout === "hero")) && hasOverlaySettings && hasVisibleOverlaySlider}
		<div class="">
			<div class="section-title">
				{i18n(I18nKey.overlaySettings)}
				<button aria-label="Reset to Default" class="btn-regular rounded-md active:scale-90"
						class:opacity-0={overlaySettingsIsDefault} class:pointer-events-none={overlaySettingsIsDefault}
						disabled={overlaySettingsIsDefault} aria-hidden={overlaySettingsIsDefault ? "true" : undefined} onclick={resetOverlaySettings}>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<div class="space-y-2">
				{#each overlaySliderItems as item (item.key)}
					{#if item.enabled}
						<div class="rounded-md bg-(--btn-regular-bg) p-2">
							<div class="flex items-center justify-between mb-1">
								<span class="text-xs font-medium text-(--btn-content) opacity-80">{item.label}</span>
								<span class="text-xs text-(--btn-content)">{item.displayValue}</span>
							</div>
							<input
								aria-label={item.ariaLabel}
								type="range"
								min={item.min}
								max={item.max}
								step={item.step}
								value={item.value}
								oninput={(e) => item.onValueChange(Number((e.currentTarget as HTMLInputElement).value))}
								class="slider w-full overlay-slider"
							/>
						</div>
					{/if}
				{/each}
			</div>
		</div>
		{/if}

		<!-- Banner Settings Section -->
		{#if (wallpaperMode === WALLPAPER_BANNER || wallpaperMode === WALLPAPER_FULLSCREEN) && hasBannerSettings}
		<div class="">
			<div class="section-title">
				{i18n(I18nKey.wallpaperSettings)}
				<button aria-label="Reset to Default" class="btn-regular rounded-md active:scale-90"
						class:opacity-0={bannerSettingsIsDefault} class:pointer-events-none={bannerSettingsIsDefault}
						disabled={bannerSettingsIsDefault} aria-hidden={bannerSettingsIsDefault ? "true" : undefined} onclick={resetBannerSettings}>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<div class="space-y-1">
				<!-- Banner Title Switch -->
				{#if isBannerTitleSwitchable}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={bannerTitleEnabled}
					onclick={toggleBannerTitleEnabled}
				>
					<Icon icon="material-symbols:titlecase-rounded" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-sm flex-1">{i18n(I18nKey.wallpaperTitle)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						 class:bg-(--primary)={bannerTitleEnabled}
						 class:bg-(--btn-regular-bg-active)={!bannerTitleEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							 class:left-0.5={!bannerTitleEnabled}
							 class:left-5={bannerTitleEnabled}></div>
					</div>
				</button>
				{/if}
				<!-- Banner Carousel Switch -->
				{#if isBannerCarouselSwitchable}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={bannerCarouselEnabled}
					onclick={toggleBannerCarouselEnabled}
				>
					<Icon icon="material-symbols:view-carousel-outline" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-sm flex-1">{i18n(I18nKey.wallpaperCarousel)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						 class:bg-(--primary)={bannerCarouselEnabled}
						 class:bg-(--btn-regular-bg-active)={!bannerCarouselEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							 class:left-0.5={!bannerCarouselEnabled}
							 class:left-5={bannerCarouselEnabled}></div>
					</div>
				</button>
				{/if}
				<!-- Waves Animation Switch（横幅模式和 classic 全屏模式） -->
				{#if isWavesSwitchable && (wallpaperMode === WALLPAPER_BANNER || (wallpaperMode === WALLPAPER_FULLSCREEN && fullscreenLayout === "classic"))}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={wavesEnabled}
					onclick={toggleWavesEnabled}
				>
					<Icon icon="material-symbols:airwave-rounded" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-sm flex-1">{i18n(I18nKey.wavesAnimation)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						 class:bg-(--primary)={wavesEnabled}
						 class:bg-(--btn-regular-bg-active)={!wavesEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							 class:left-0.5={!wavesEnabled}
							 class:left-5={wavesEnabled}></div>
					</div>
				</button>
				{/if}
				<!-- Gradient Transition Switch（横幅模式和 classic 全屏模式） -->
				{#if isGradientSwitchable && (wallpaperMode === WALLPAPER_BANNER || (wallpaperMode === WALLPAPER_FULLSCREEN && fullscreenLayout === "classic"))}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={gradientEnabled}
					onclick={toggleGradientEnabled}
				>
					<Icon icon="material-symbols:gradient" class="text-[1.25rem] shrink-0"></Icon>
					<span class="text-sm flex-1">{i18n(I18nKey.gradientTransition)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						 class:bg-(--primary)={gradientEnabled}
						 class:bg-(--btn-regular-bg-active)={!gradientEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							 class:left-0.5={!gradientEnabled}
							 class:left-5={gradientEnabled}></div>
					</div>
				</button>
				{/if}
			</div>
		</div>
		{/if}
	{/if}

	{#if activeTab === "developer"}
		<div class="section-title">{i18n(I18nKey.settingsTabDeveloper)}</div>
		<div class="mb-2"><PlaybackDiagnostics lang={siteConfig.lang || "en"} /></div>
		<button type="button" class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all" onclick={downloadMusicTrace}>
			<Icon icon="material-symbols:monitor-heart-outline" class="text-[1.25rem] shrink-0"></Icon>
			<span class="text-sm flex-1">{i18n(I18nKey.exportMusicDiagnostics)}</span>
			<Icon icon="material-symbols:download-rounded" class="text-[1.15rem] shrink-0"></Icon>
		</button>
		<p class="mt-2 px-1 text-xs text-gray-500 dark:text-gray-400">{i18n(I18nKey.musicDiagnosticsHint)}</p>
	{/if}

	<!-- Effects Tab: Sakura -->
	{#if activeTab === "effects"}
		{#if isSakuraSwitchable}
		<div class="">
			<div class="section-title">
				{i18n(I18nKey.effectsSettings)}
				<button aria-label="Reset to Default" class="btn-regular rounded-md active:scale-90"
						class:opacity-0={sakuraEnabled === defaultSakuraEnabled} class:pointer-events-none={sakuraEnabled === defaultSakuraEnabled}
						disabled={sakuraEnabled === defaultSakuraEnabled} aria-hidden={sakuraEnabled === defaultSakuraEnabled ? "true" : undefined}
						onclick={() => { sakuraEnabled = defaultSakuraEnabled; setSakuraEnabled(defaultSakuraEnabled); }}>
					<div class="text-(--btn-content)">
						<Icon icon="fa7-solid:arrow-rotate-left" class="text-[0.75rem]"></Icon>
					</div>
				</button>
			</div>
			<button
				class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
				class:bg-(--btn-regular-bg-hover)={sakuraEnabled}
				onclick={toggleSakuraEnabled}
			>
				<Icon icon="mdi:flower-poppy" class="text-[1.25rem] shrink-0"></Icon>
				<span class="text-sm flex-1">{i18n(I18nKey.sakuraEffect)}</span>
				<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
					 class:bg-(--primary)={sakuraEnabled}
					 class:bg-(--btn-regular-bg-active)={!sakuraEnabled}>
					<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
						 class:left-0.5={!sakuraEnabled}
						 class:left-5={sakuraEnabled}></div>
				</div>
			</button>
		</div>
		{/if}
	{/if}
</div>
{/if}

<style>
	/* 由 MainGridLayout.astro 原生挂载于 #site-overlay-layer 内：保持与流萤桌面顶栏右缘对齐，同时在聊天室实底呈现 */
	:global(#site-overlay-layer #display-setting) {
		right: max(1rem, calc((100vw - min(92vw, var(--page-width, 90rem))) / 2 + 1rem));
	}

	@media (max-width: 1279px) {
		:global(#site-overlay-layer #display-setting) {
			right: 1rem;
		}
	}

	:global(html[data-chat-page] #site-overlay-layer #display-setting) {
		right: 0.75rem;
		top: 4.5rem;
		background-color: var(--skin-surface, var(--float-panel-bg, #ffffff)) !important;
		border: 1px solid var(--skin-line, rgba(148, 163, 184, 0.28)) !important;
		color: var(--skin-text, inherit);
		backdrop-filter: none !important;
		-webkit-backdrop-filter: none !important;
		box-shadow: 0 12px 30px rgba(15, 23, 42, 0.22);
	}

	@media (max-width: 767px) {
		:global(html[data-chat-page] #site-overlay-layer #display-setting) {
			top: 3.75rem;
		}
	}
</style>
