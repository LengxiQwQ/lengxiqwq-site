import type { HomeThemeId } from "../registry";

export interface MacaronVariantEntry {
	id: Exclude<HomeThemeId, "macaron-journal" | "classic-firefly">;
	variantAttr: string;
	num: string;
	name: string;
	shortName: string;
	description: string;
	swatches: [string, string, string, string];
}

export const MACARON_VARIANT_CATALOG: readonly MacaronVariantEntry[] = [
	{
		id: "macaron-v01",
		variantAttr: "atelier-v01",
		num: "草莓",
		name: "草莓蕾丝糖纸手账",
		shortName: "草莓",
		description: "扇贝蕾丝糖纸、蝴蝶结褶皱吊签、格纹布面头像板与八音盒播放器",
		swatches: ["#FDF4F6", "#DF7B97", "#63B496", "#F7DF9C"],
	},
] as const;
