import type {
	ThemeDeclaration,
	ThemeFamilyDefinition,
} from "@/themes/contracts";
import { CINEMA_FAMILY } from "@/themes/families/cinema/family";

/**
 * 仅限开发/测试环境的扩展样例纯静态声明（100% 纯 TS，零 .svelte / 零 .css 导入）：
 * - 即使在 DEV SSR 下被同步消费，也绝不会在未启用开发主题的干净页面触发 Cinema*.svelte 样式/脚本请求；
 * - 生产构建在编译期由 `import.meta.env.DEV` 剪枝完全剥离。
 */
export const DEV_FAMILY_DEFINITIONS: readonly ThemeFamilyDefinition[] = [
	CINEMA_FAMILY,
] as const;

/** 声明哪些开发家族提供了专属常驻槽位适配器（供 ThemeChromeSlot 避免冷启动闪占位壳） */
export const DEV_FAMILIES_WITH_CUSTOM_CHROME: readonly string[] = [
	"cinema",
] as const;

export const DEV_EXTENSION_THEME_DECLARATIONS: readonly ThemeDeclaration[] = [
	{
		id: "dev-firefly-dusk",
		family: "firefly",
		skin: "firefly-dusk",
		name: "流萤暮色（开发分支样例）",
		shortName: "暮色",
		description: "复用流萤家族全部功能的开发分支皮肤，验证同家族换肤零外壳重建",
		swatches: ["#F4ECE3", "#C87A4B", "#D9A86C", "#2B221D"],
		badge: "DEV·流萤",
		surfaceLight: "#f4ece3",
		surfaceDark: "#1c1512",
		wallpapers: {
			defaultWallpaperId: "miku-love-letter",
			wallpaperIds: ["miku-love-letter", "qiqi-klee-warm"],
		},
		devOnly: true,
	},
	{
		id: "dev-macaron-matcha",
		family: "macaron",
		skin: "matcha-cream",
		name: "抹茶奶油手账（开发皮肤样例）",
		shortName: "抹茶",
		description: "仅覆写配色变量的新手账皮肤，缺少装饰自动回退手账默认部件",
		swatches: ["#F0F5EE", "#529B76", "#8CC49E", "#27332A"],
		badge: "DEV·手账",
		surfaceLight: "#f0f5ee",
		surfaceDark: "#121b16",
		wallpapers: {
			defaultWallpaperId: "miku-garden-porch",
			wallpaperIds: ["miku-garden-porch", "bocchi-cream-studio"],
		},
		devOnly: true,
	},
	{
		id: "dev-cinema-noir",
		family: "cinema",
		skin: "cinema-noir",
		name: "胶片影院（无侧栏异构家族样例）",
		shortName: "影院",
		description: "无侧栏全屏宽幅异构家族，复用全站导航、文章与聊天业务",
		swatches: ["#F4F1EA", "#B8843B", "#544D45", "#0F1014"],
		badge: "DEV·异构",
		surfaceLight: "#f4f1ea",
		surfaceDark: "#0f1014",
		wallpapers: {
			defaultWallpaperId: "klee-nahida-dining",
			wallpaperIds: ["klee-nahida-dining"],
		},
		devOnly: true,
	},
] as const;

export const DEV_THEMES_STORAGE_KEY: string = "lengxi-dev-themes";

/** 判断当前本地开发环境是否显式开启了开发扩展样例展示（生产环境恒为 false） */
export function isDevThemesEnabledInBrowser(): boolean {
	if (typeof window === "undefined" || !import.meta.env.DEV) return false;
	try {
		const params = new URLSearchParams(window.location.search);
		if (params.get("devThemes") === "1") {
			window.localStorage.setItem(DEV_THEMES_STORAGE_KEY, "1");
			return true;
		}
		if (params.get("devThemes") === "0") {
			window.localStorage.removeItem(DEV_THEMES_STORAGE_KEY);
			const stored = (
				window.localStorage.getItem("lengxi-home-theme") || ""
			).trim();
			if (DEV_EXTENSION_THEME_DECLARATIONS.some((d) => d.id === stored)) {
				window.localStorage.setItem("lengxi-home-theme", "macaron-journal");
			}
			return false;
		}
		const queryTheme = (params.get("theme") || "").trim();
		if (DEV_EXTENSION_THEME_DECLARATIONS.some((d) => d.id === queryTheme)) {
			return true;
		}
		if (window.localStorage.getItem(DEV_THEMES_STORAGE_KEY) === "1") {
			return true;
		}
		const storedTheme = (
			window.localStorage.getItem("lengxi-home-theme") || ""
		).trim();
		if (DEV_EXTENSION_THEME_DECLARATIONS.some((d) => d.id === storedTheme)) {
			return true;
		}
	} catch {
		// ignore storage/URL errors
	}
	return false;
}
