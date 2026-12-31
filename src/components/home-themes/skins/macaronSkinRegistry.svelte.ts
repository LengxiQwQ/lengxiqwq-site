import type { MusicBridgeSnapshot } from "../macaron/musicStore.svelte";
import type { MacaronProfileData, MacaronTrack } from "../macaron/types";
import {
	BRAND_LOGO_LOCKUP,
	type FooterMascotItem,
} from "../macaron/variantAssets";
import { getRuntimeThemeCatalog, type ThemeSkinId } from "../registry";
import { ATELIER_V01_FOOTER_PEEKERS } from "./strawberry-lace/assets";

export interface ProfileBoardSlotProps {
	profile: MacaronProfileData;
	avatarSecretActive: boolean;
	avatarBurstKey: number;
	onAvatarTap: () => void;
}

export interface PlayerStageSlotProps {
	currentTrack: MacaronTrack;
	musicState: MusicBridgeSnapshot;
	isDraggingProgress: boolean;
	displayCurrentTime: string;
	trackCounter: string;
	onTogglePlay: () => void;
}

export type MacaronPartSlot =
	| "profileBoard"
	| "playerStage"
	| "footerBell"
	| "footerMascots"
	| "skinCopy";

export interface MacaronSkinConfig {
	skinId: ThemeSkinId;
	/** 导航栏招牌徽章图（缺省使用默认融合招牌） */
	brandLogoSrc?: string;
	/** 导航栏品牌使用紧凑圆形徽章 + 文字标题（如草莓店员徽章）还是宽幅锁标 */
	brandMode?: "lockup" | "badge-title";
	/** 导航栏招牌旁的小型手工徽标文案 */
	navbarBadgeText?: string;
	/** 导航栏配色盒标题文案 */
	paletteHeading?: string;
	/** 首页 Hero 下滑引导按钮文案 */
	heroScrollLabel?: string;
	/** 聊天室皮肤展示名称 */
	chatThemeName?: string;
	/** 音乐盒标题文案 */
	musicHeading?: string;
	/** 右侧栏统计小票副标题文案 */
	receiptSubLabel?: string;
	/** 页脚印章文案 */
	footerSealLabel?: string;
	/** 站长头像 5 连击彩蛋提示文案 */
	avatarEasterEggToast?: string;
	/** 专属页脚探头角色池（缺省则从 23 位通用角色池随机抽选 6 位） */
	footerMascots?: readonly FooterMascotItem[];
	/** 是否显示顶部和纸胶带 / 扇贝蕾丝装饰 */
	showFooterScallop?: boolean;
}

const STRAWBERRY_MASCOTS: readonly FooterMascotItem[] =
	ATELIER_V01_FOOTER_PEEKERS.map((item) => ({
		id: item.id,
		name: item.name,
		anime: item.anime,
		src: item.src,
		edgeOffsetPct: 6.2,
		morning: item.morning,
		afternoon: item.afternoon,
		evening: item.evening,
		night: item.night,
	}));

const DEFAULT_ZAKKA_SKIN: MacaronSkinConfig = {
	skinId: "zakka-paper",
	brandLogoSrc: BRAND_LOGO_LOCKUP.src,
	brandMode: "lockup",
	navbarBadgeText: "手账铺",
	paletteHeading: "手账配色盒",
	heroScrollLabel: "翻开手账",
	chatThemeName: "燕麦手账茶室",
	musicHeading: "杂货铺音乐盒",
	receiptSubLabel: "手账杂货铺盘点",
	footerSealLabel: "手账封底",
	avatarEasterEggToast: "隐藏彩蛋触发！送你一屉热腾腾的小笼包 OωO",
	showFooterScallop: false,
};

/**
 * 4 套保留皮肤纯静态元数据定义表：
 * 不在 .svelte.ts 注册表中缓存或经 $state 代理包装任何 Svelte 组件构造函数，
 * 各皮肤专属插槽组件由父级 .svelte 组件直接静态导入，彻底根除 Vite Dev SSR HMR 后 ssr_context 实例分裂报错。
 */
const STATIC_RETAINED_SKINS: Record<string, MacaronSkinConfig> = {
	"zakka-paper": DEFAULT_ZAKKA_SKIN,
	"strawberry-lace": {
		...DEFAULT_ZAKKA_SKIN,
		skinId: "strawberry-lace",
		navbarBadgeText: "草莓糖纸",
		paletteHeading: "糖纸配色盒",
		heroScrollLabel: "拆开糖纸",
		chatThemeName: "草莓蕾丝茶室",
		musicHeading: "草莓蕾丝八音盒",
		receiptSubLabel: "草莓糖纸铺盘点",
		footerSealLabel: "草莓糖纸封底",
		avatarEasterEggToast: "隐藏彩蛋触发！送你一屉热腾腾的小笼包 OωO",
		footerMascots: STRAWBERRY_MASCOTS,
		showFooterScallop: true,
	},
	"ocean-soda": {
		...DEFAULT_ZAKKA_SKIN,
		skinId: "ocean-soda",
		navbarBadgeText: "海盐汽水",
		paletteHeading: "汽水配色盒",
		heroScrollLabel: "开启汽水",
		chatThemeName: "海盐汽水茶室",
		musicHeading: "海盐汽水随身听",
		receiptSubLabel: "海盐汽水铺盘点",
		footerSealLabel: "海盐汽水封底",
		avatarEasterEggToast: "啵！玻璃珠掉进波子汽水里啦 ~",
		showFooterScallop: false,
	},
	"cyber-vapor": {
		...DEFAULT_ZAKKA_SKIN,
		skinId: "cyber-vapor",
		navbarBadgeText: "VHS",
		paletteHeading: "霓虹配色盒",
		heroScrollLabel: "播放磁带",
		chatThemeName: "霓虹音像茶室",
		musicHeading: "HI-FI 磁带机",
		receiptSubLabel: "霓虹音像店盘点",
		footerSealLabel: "霓虹音像封底",
		avatarEasterEggToast: "HI-FI STEREO · 磁带倒带完成 ♪",
		showFooterScallop: false,
	},
};

export interface MacaronSkinCopyVariant {
	variant: string;
	config: MacaronSkinConfig;
}

export const DEFAULT_MACARON_SKIN_CONFIG: MacaronSkinConfig =
	DEFAULT_ZAKKA_SKIN;

export function hasRegisteredMacaronSkin(skinId: ThemeSkinId): boolean {
	return Object.hasOwn(STATIC_RETAINED_SKINS, skinId);
}

export function getMacaronSkinConfig(skinId: ThemeSkinId): MacaronSkinConfig {
	return STATIC_RETAINED_SKINS[skinId] ?? DEFAULT_ZAKKA_SKIN;
}

/** 按部件槽位从运行时主题目录（ThemeDeclaration.visualParts）单一事实源解析变体，省略槽位自动回退 "default" */
export function resolveMacaronPartVariant(
	skinId: ThemeSkinId,
	slot: MacaronPartSlot,
): string {
	const declaration = getRuntimeThemeCatalog().find(
		(theme) => theme.skin === skinId,
	);
	return declaration?.visualParts?.[slot] ?? "default";
}

export function getAllMacaronSkins(): MacaronSkinConfig[] {
	return Object.values(STATIC_RETAINED_SKINS);
}

/** 按 skinCopy 变体去重返回皮肤文案清单，确保 "default" 仅输出一份节点 */
export function getMacaronSkinCopyVariants(): MacaronSkinCopyVariant[] {
	const seen = new Set<string>();
	const result: MacaronSkinCopyVariant[] = [];
	for (const config of Object.values(STATIC_RETAINED_SKINS)) {
		const variant = resolveMacaronPartVariant(config.skinId, "skinCopy");
		if (seen.has(variant)) continue;
		seen.add(variant);
		result.push({ variant, config });
	}
	return result;
}
