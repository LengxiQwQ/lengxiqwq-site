import type {
	PageDescriptor,
	PageRegionVisibility,
	PageScrollOwner,
	SiteLayoutMode,
	SiteNavItem,
	SiteProfileData,
	SiteShellData,
	SiteStatsData,
} from "./page";

/** 保留的五个公开站点主题 ID */
export type PublicThemeId =
	| "macaron-journal"
	| "macaron-v01"
	| "theme-ocean-soda"
	| "theme-cyber-vapor"
	| "classic-firefly";

/** 站点主题 ID（包含五个公开 ID 与开发/测试扩展样例 ID） */
export type ThemeId = PublicThemeId | (string & {});

/** 界面家族 ID：firefly 与 macaron 平级，支持新增任意异构家族 */
export type ThemeFamilyId = "firefly" | "macaron" | (string & {});

/** 皮肤标识 */
export type ThemeSkinId =
	| "firefly"
	| "zakka-paper"
	| "strawberry-lace"
	| "ocean-soda"
	| "cyber-vapor"
	| (string & {});

/** 外壳承载适配器：astro-static（如流萤沿用 Astro 原生区域）| persistent-slots（如手账/异构家族走常驻槽位） */
export type FamilyChromeHost = "astro-static" | "persistent-slots";

/** 轻量皮肤包模块契约（与具体组件目录解耦） */
export interface ThemeSkinModule {
	skinId: ThemeSkinId;
	/** 兼容历史 data-macaron-variant 属性值（逐步由 data-theme-skin 接管） */
	legacyVariantAttr?: string;
}

/** 家族常驻槽位适配器入参（供通用槽位宿主与非默认常驻家族共享） */
export interface FamilyChromeSlotProps {
	slot: "hero" | "top" | "left" | "right" | "bottom";
	siteTitle: string;
	navLinks: SiteNavItem[];
	currentPath: string;
	isDark: boolean;
	onToggleDark: () => void;
	shellData?: SiteShellData | null;
	profile?: SiteProfileData | null;
	stats?: SiteStatsData | null;
}

/** 站点主壁纸设备裁切类型 */
export type WallpaperDevice = "desktop" | "mobile";

/** 站点主壁纸资源声明（设备裁切与失效应急底色同源绑定） */
export interface SiteWallpaperAsset {
	id: string;
	label: string;
	desktopSrc: string;
	mobileSrc?: string;
	position?: string;
	dot?: string;
	fallbackColor: string;
	darkFallbackColor?: string;
	legacyIds?: readonly string[];
	defaultHue?: number;
}

/**
 * 主题与站点主壁纸的灵活配置（支持 1 对 1、1 对多与多对多共享）：
 * - 一个主题可配置 1 张（固定单图）或多张（主题内自由切换）站点壁纸；
 * - 同一张站点壁纸也可被多个主题共同引用；
 * - `defaultWallpaperId` 必须包含在 `wallpaperIds` 中。
 */
export interface ThemeWallpaperConfig {
	defaultWallpaperId: string;
	wallpaperIds: readonly string[];
}

/** 单个主题的纯静态声明（不含任何 Svelte 组件构造函数，安全供 SSR 与首帧脚本同源消费） */
export interface ThemeDeclaration {
	id: ThemeId;
	family: ThemeFamilyId;
	skin: ThemeSkinId;
	/** 兼容历史 URL 参数或存储中的旧主题 ID（例如 "native" -> "classic-firefly"） */
	legacyIds?: readonly string[];
	/** 兼容历史 DOM 家族别名（例如 "native"） */
	legacyFamilyAliases?: readonly string[];
	/** 兼容过渡期 HTML 属性 data-macaron-variant */
	legacyVariantAttr?: string;
	name: string;
	shortName: string;
	description: string;
	swatches: readonly [string, string, string, string];
	badge?: string;
	/** 首帧画布底色（亮/暗），用于避免冷启动闪烁及壁纸缺失占位 */
	surfaceLight: string;
	surfaceDark: string;
	/** 站点主壁纸灵活配置（支持单图或多图集合，且允许跨主题共享同图） */
	wallpapers: ThemeWallpaperConfig;
	/** 家族内按部件独立覆盖声明（如 playerStage / profileBoard / footerBell / footerMascots / skinCopy；缺省槽位自动回退 "default"） */
	visualParts?: Readonly<Record<string, string>>;
	/** 仅开发/测试环境启用的扩展样例，生产选择器不可见且不改变默认主题 */
	devOnly?: boolean;
}

/** 家族呈现解析结果（输入页面描述，输出宿主需要执行的最终布局、滚动归属与区域可见性） */
export interface FamilyPresentation {
	family: ThemeFamilyId;
	chromeHost: FamilyChromeHost;
	/** 首页是否使用家族自定义主体（false 表示沿用主仓原生文章流） */
	hasCustomHomeFeed: boolean;
	/** 经家族规则裁决后的最终有效布局（明确区分于 page.layout 页面原始需求） */
	effectiveLayout: SiteLayoutMode;
	scrollOwner: PageScrollOwner;
	/** 家族实际启用的区域开关（直接驱动首帧、样式与槽位挂载） */
	regions: PageRegionVisibility;
}

/** 界面家族中立定义契约（所有家族平级消费，宿主与首帧由此直接派生呈现） */
export interface ThemeFamilyDefinition {
	id: ThemeFamilyId;
	name: string;
	description: string;
	chromeHost: FamilyChromeHost;
	hasCustomHomeFeed: boolean;
	resolvePresentation: (page: PageDescriptor) => FamilyPresentation;
}

/** 兼容遗留入口元数据（每个兼容入口必须记录移除条件） */
export interface CompatibilityEntry {
	id: string;
	source: string;
	target: string;
	removalCondition: string;
}

/** 站点动作统一接口契约（供宿主、家族控件、聊天工作区共用） */
export interface SiteActionTriggerOptions {
	triggerEl?: HTMLElement | null;
}

export type SiteThemeSwitchStatus =
	| "switched"
	| "unchanged"
	| "cancelled"
	| "failed";

export interface SiteThemeSwitchResult {
	ok: boolean;
	status: SiteThemeSwitchStatus;
	themeId: ThemeId;
}

export type SiteWallpaperSelectReason =
	| "switched-wallpaper"
	| "switched-theme-and-wallpaper"
	| "ambiguous-theme-choice"
	| "invalid"
	| "cancelled"
	| "failed";

export interface SiteWallpaperSelectResult {
	ok: boolean;
	reason: SiteWallpaperSelectReason;
	themeId?: ThemeId;
	wallpaperId?: string;
	candidateThemeIds?: readonly ThemeId[];
}

export interface SiteActions {
	selectTheme: (themeId: ThemeId) => Promise<SiteThemeSwitchResult>;
	selectSiteWallpaper: (
		wallpaperId: string,
		explicitThemeId?: ThemeId,
	) => Promise<SiteWallpaperSelectResult>;
	openSearch: (opts?: SiteActionTriggerOptions) => void;
	closeSearch: () => void;
	openSettings: (
		opts?: SiteActionTriggerOptions & { scope?: "site" | "chat" },
	) => void;
	openColorModePanel: (opts?: SiteActionTriggerOptions) => void;
	openNavigationDrawer: (opts?: SiteActionTriggerOptions) => void;
	closeAllOverlays: (exceptPanelId?: string) => void;
	setSiteChromeInert: (inert: boolean) => void;
	pauseSiteMusic: () => boolean;
	navigate: (href: string) => void;
	showToast: (message: string) => void;
	getCurrentPageDescriptor: () => PageDescriptor;
}
