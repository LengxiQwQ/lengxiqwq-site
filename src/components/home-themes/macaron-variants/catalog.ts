import type { HomeThemeId, ThemeSkinId } from "../registry";

export interface MacaronVariantEntry {
	id: Exclude<HomeThemeId, "macaron-journal" | "classic-firefly">;
	skin: ThemeSkinId;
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
		skin: "strawberry-lace",
		variantAttr: "atelier-v01",
		num: "甜系",
		name: "草莓蕾丝糖纸",
		shortName: "草莓",
		description: "扇贝蕾丝糖纸、蝴蝶结褶皱吊签、格纹布面头像板与黄铜发条八音盒",
		swatches: ["#FAF2F1", "#DF7B97", "#63B496", "#F7DF9C"],
	},
	{
		id: "theme-ocean-soda",
		skin: "ocean-soda",
		variantAttr: "ocean-soda",
		num: "清夏",
		name: "海盐汽水玻璃珠",
		shortName: "汽水",
		description:
			"盛夏冲绳弹珠汽水底纸、船舱舷窗气泡头像、双轴卡带随身听与波子瓶铃",
		swatches: ["#EFF7FC", "#3294D1", "#48B5A3", "#EAB434"],
	},
	{
		id: "theme-cyber-vapor",
		skin: "cyber-vapor",
		variantAttr: "cyber-vapor",
		num: "复古",
		name: "霓虹磁带音像店",
		shortName: "霓虹",
		description:
			"80s City Pop 音像海报纸、VHS 录像带头像盒、HI-FI 双轴磁带机与星芒铃",
		swatches: ["#F3F1FC", "#D93E88", "#219FB5", "#7255DC"],
	},
] as const;
