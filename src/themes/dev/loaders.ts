import type { Component } from "svelte";
import type {
	FamilyChromeSlotProps,
	SiteHomeComponent,
	ThemeFamilyId,
	ThemeSkinId,
	ThemeSkinModule,
} from "@/themes/contracts";

export interface DevFamilyLoaderEntry {
	homeFeedLoader?: () => Promise<{ default: SiteHomeComponent }>;
	chromeSlotLoader?: () => Promise<{
		default: Component<FamilyChromeSlotProps>;
	}>;
}

/**
 * 仅限 DEV 客户端按需动态导入的开发样例组件/样式加载器：
 * 绝不被 SSR 或未启用 devThemes 的干净页面静态导入，杜绝干净页面偷跑 Cinema*.svelte 样式。
 */
const DEV_FAMILY_LOADERS: Partial<Record<ThemeFamilyId, DevFamilyLoaderEntry>> =
	{
		cinema: {
			homeFeedLoader: () =>
				import("@/themes/families/cinema/CinemaHomeFeed.svelte"),
			chromeSlotLoader: () =>
				import("@/themes/families/cinema/CinemaChromeSlot.svelte"),
		},
	};

const DEV_SKIN_LOADERS: Partial<
	Record<ThemeSkinId, () => Promise<ThemeSkinModule>>
> = {
	"firefly-dusk": async () => {
		await import("@/themes/families/firefly/skins/firefly-dusk.css");
		return { skinId: "firefly-dusk" };
	},
	"matcha-cream": async () => {
		await import("@/themes/families/macaron/skins/matcha-cream.css");
		return { skinId: "matcha-cream" };
	},
	"cinema-noir": async () => {
		await import("@/themes/families/cinema/cinema.css");
		return { skinId: "cinema-noir" };
	},
};

export function getDevFamilyLoaders(
	familyId: ThemeFamilyId,
): DevFamilyLoaderEntry | undefined {
	return DEV_FAMILY_LOADERS[familyId];
}

export function getDevSkinLoader(
	skinId: ThemeSkinId,
): (() => Promise<ThemeSkinModule>) | undefined {
	return DEV_SKIN_LOADERS[skinId];
}
