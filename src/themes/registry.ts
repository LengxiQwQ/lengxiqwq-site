import type {
	CompatibilityEntry,
	PublicThemeId,
	SiteWallpaperAsset,
	ThemeDeclaration,
	ThemeId,
} from "./contracts";
import { PROVISIONAL_SITE_WALLPAPER_ASSETS } from "./wallpaperCatalog";

export const DEFAULT_PUBLIC_THEME_ID: PublicThemeId = "macaron-journal";
export const SITE_THEME_STORAGE_KEY: string = "lengxi-home-theme";
export const SITE_THEME_WALLPAPER_MAP_KEY: string =
	"lengxi-theme-wallpapers-v1";
export const SITE_THEME_CHANGE_EVENT: string = "lengxi:home-theme-change";
export const SITE_THEME_ROUTE_SYNC_EVENT: string =
	"lengxi:home-theme-route-sync";

/**
 * 站点主壁纸资源目录（已解耦至 `src/themes/wallpaperCatalog.ts`，当前 5 套配图均为暂定 M:N 初始方案）
 */
export const SITE_WALLPAPER_ASSETS: readonly SiteWallpaperAsset[] =
	PROVISIONAL_SITE_WALLPAPER_ASSETS;

/** 向后兼容别名（与 SITE_WALLPAPER_ASSETS 同源） */
export const FORMAL_SITE_WALLPAPER_ASSETS: readonly SiteWallpaperAsset[] =
	SITE_WALLPAPER_ASSETS;

/**
 * 全站唯一权威公开主题声明目录（单一事实源）
 * - 首帧脚本、运行时状态、主题切换器、壁纸选图、显隐 CSS 均由此单一数组派生；
 * - firefly 与 macaron 平级；不再以 native-ssr / custom-svelte 决定家族能力；
 * - 按用户拍板的灵活 M:N 方案：当前为 5 套主题按配色各分配 1 张初始壁纸，
 *   后续往任意主题的 `wallpapers.wallpaperIds` 添加更多 ID 即可启用该主题内多图切换或跨主题共享同图。
 */
export const PUBLIC_THEME_DECLARATIONS: readonly ThemeDeclaration[] = [
	{
		id: "macaron-journal",
		family: "macaron",
		skin: "zakka-paper",
		legacyVariantAttr: "v01",
		name: "马卡龙手账杂货铺",
		shortName: "手账",
		description: "燕麦点阵手账纸、手工毛边卡片、复古黑胶唱机与桌沿探头店员",
		swatches: ["#F6EFE4", "#DF7B97", "#63B496", "#E7C055"],
		badge: "默认",
		surfaceLight: "#f6efe4",
		surfaceDark: "#1a1620",
		wallpapers: {
			defaultWallpaperId: "sakura-slope",
			wallpaperIds: ["sakura-slope"],
		},
	},
	{
		id: "macaron-v01",
		family: "macaron",
		skin: "strawberry-lace",
		legacyVariantAttr: "atelier-v01",
		name: "草莓蕾丝糖纸",
		shortName: "草莓",
		description: "扇贝蕾丝糖纸、蝴蝶结褶皱吊签、格纹布面头像板与黄铜发条八音盒",
		swatches: ["#FAF2F1", "#DF7B97", "#63B496", "#F7DF9C"],
		badge: "甜系",
		surfaceLight: "#faf2f1",
		surfaceDark: "#1c1622",
		wallpapers: {
			defaultWallpaperId: "macaron-room",
			wallpaperIds: ["macaron-room"],
		},
		visualParts: {
			profileBoard: "strawberry-lace",
			playerStage: "strawberry-lace",
			footerBell: "strawberry-lace",
			footerMascots: "strawberry-lace",
			skinCopy: "strawberry-lace",
		},
	},
	{
		id: "theme-ocean-soda",
		family: "macaron",
		skin: "ocean-soda",
		legacyVariantAttr: "ocean-soda",
		name: "海盐汽水玻璃珠",
		shortName: "汽水",
		description:
			"盛夏冲绳弹珠汽水底纸、船舱舷窗气泡头像、双轴卡带随身听与波子瓶铃",
		swatches: ["#EFF7FC", "#3294D1", "#48B5A3", "#EAB434"],
		badge: "清夏",
		surfaceLight: "#eff7fc",
		surfaceDark: "#111b26",
		wallpapers: {
			defaultWallpaperId: "ocean-sky",
			wallpaperIds: ["ocean-sky"],
		},
		visualParts: {
			profileBoard: "ocean-soda",
			playerStage: "ocean-soda",
			footerBell: "ocean-soda",
			skinCopy: "ocean-soda",
		},
	},
	{
		id: "theme-cyber-vapor",
		family: "macaron",
		skin: "cyber-vapor",
		legacyVariantAttr: "cyber-vapor",
		name: "霓虹磁带音像店",
		shortName: "霓虹",
		description:
			"80s City Pop 音像海报纸、VHS 录像带头像盒、HI-FI 双轴磁带机与星芒铃",
		swatches: ["#F3F1FC", "#D93E88", "#219FB5", "#7255DC"],
		badge: "复古",
		surfaceLight: "#f3f1fc",
		surfaceDark: "#131024",
		wallpapers: {
			defaultWallpaperId: "cyber-encore",
			wallpaperIds: ["cyber-encore"],
		},
		visualParts: {
			profileBoard: "cyber-vapor",
			playerStage: "cyber-vapor",
			footerBell: "cyber-vapor",
			skinCopy: "cyber-vapor",
		},
	},
	{
		id: "classic-firefly",
		family: "firefly",
		skin: "firefly",
		legacyIds: ["native"],
		legacyFamilyAliases: ["native"],
		name: "原版流萤",
		shortName: "原版",
		description: "经典动漫壁纸横幅、通透卡片与原有双侧栏布局",
		swatches: ["#F4F6FA", "#E86E8A", "#7C9BE8", "#2B303A"],
		surfaceLight: "#f4f6fa",
		surfaceDark: "#16181f",
		wallpapers: {
			defaultWallpaperId: "firefly-breeze",
			wallpaperIds: ["firefly-breeze"],
		},
	},
] as const;

/** 已登记的兼容入口与移除条件（按 docs/site-refactor.md 阶段 1 要求登记） */
export const THEME_COMPATIBILITY_ENTRIES: readonly CompatibilityEntry[] = [
	{
		id: "legacy-theme-id-native",
		source: '?theme=native / localStorage["lengxi-home-theme"]="native"',
		target: "classic-firefly (family: firefly)",
		removalCondition:
			"确认外部历史链接与访客旧存储不再携带 native 后经用户批准移除。",
	},
	{
		id: "legacy-attr-macaron-variant",
		source: "html[data-macaron-variant]",
		target: "html[data-theme-skin]",
		removalCondition:
			"阶段 5/8 完成所有 CSS 与外部脚本向 data-theme-skin 迁移并核查 0 引用后移除。",
	},
	{
		id: "legacy-attr-home-theme-active",
		source: 'html[data-home-theme-active="true"]',
		target: "html[data-theme-family] + html[data-theme-chrome]",
		removalCondition:
			"阶段 8 完成全站样式与脚本收口且核查无旧选择器依赖后移除。",
	},
	{
		id: "legacy-hero-wallpaper-storage",
		source: 'localStorage["lengxi-hero-wallpaper-v2"] / html[data-hero-wp]',
		target: "统一站点主题与多对多壁纸目录（lengxi-theme-wallpapers-v1）",
		removalCondition:
			"完成一个发布周期旧壁纸偏好平滑迁移且确认无外部依赖后评估移除。",
	},
] as const;

/**
 * 获取主题声明目录（100% 生产纯净，不静态导入任何开发样例模块）：
 * - 默认返回 5 套公开主题；
 * - 若调用方（例如编译期 `import.meta.env.DEV` 守卫分支或单测）显式传入扩展声明，则按无重合并返回。
 */
export function getThemeCatalog(
	extraDeclarations?: readonly ThemeDeclaration[],
): readonly ThemeDeclaration[] {
	if (!extraDeclarations || extraDeclarations.length === 0) {
		return PUBLIC_THEME_DECLARATIONS;
	}
	const combined: ThemeDeclaration[] = [...PUBLIC_THEME_DECLARATIONS];
	for (const item of extraDeclarations) {
		if (!combined.some((existing) => existing.id === item.id)) {
			combined.push(item);
		}
	}
	return combined;
}

export function getThemeDeclarationById(
	id: ThemeId,
	extraDeclarations?: readonly ThemeDeclaration[],
): ThemeDeclaration {
	const list = getThemeCatalog(extraDeclarations);
	return list.find((item) => item.id === id) ?? PUBLIC_THEME_DECLARATIONS[0];
}
