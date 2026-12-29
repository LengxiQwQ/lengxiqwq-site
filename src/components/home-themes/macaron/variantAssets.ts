export const VARIANT_ID = "v01" as const;

export const BRAND_LOGO_STORAGE_KEY = "lengxi-macaron-brand-logo-v01";

export interface VariantMeta {
	id: string;
	name: string;
	englishName: string;
	tagline: string;
	swatches: [string, string, string, string];
}

export interface BrandLogoOption {
	id: string;
	label: string;
	src: string;
	subtitle: string;
}

export interface FooterMascotItem {
	id: string;
	name: string;
	anime: string;
	src: string;
	morning: string;
	afternoon: string;
	evening: string;
	night: string;
}

export const VARIANT_META: VariantMeta = {
	id: VARIANT_ID,
	name: "糖纸活页 · 杂货铺旗舰版",
	englishName: "Flagship Sugar-Paper Loose-Leaf Journal",
	tagline:
		"以 V01 草莓糖纸手账为主体，融合 V08 活页打孔/回形针/导航栏/木签筒与 V07 可切换花房标本名片",
	swatches: ["#FFFDF8", "#DF7B97", "#63B496", "#F7E5B4"],
};

export const BRAND_LOGOS: BrandLogoOption[] = [
	{
		id: "logo-1",
		label: "糖纸小店员",
		src: "/assets/decor/logos/logo-1.webp",
		subtitle: "奶油围裙 · 胶带与手工剪",
	},
	{
		id: "logo-2",
		label: "笔筒三花猫",
		src: "/assets/decor/logos/logo-2.webp",
		subtitle: "薄荷陶杯 · 钢笔与蝴蝶结",
	},
	{
		id: "logo-3",
		label: "蕾丝花边章",
		src: "/assets/decor/logos/logo-3.webp",
		subtitle: "邮票花边 · 复古钢笔胶带",
	},
	{
		id: "logo-4",
		label: "茶点速写本",
		src: "/assets/decor/logos/logo-4.webp",
		subtitle: "下午茶 · 速写本与草莓蛋糕",
	},
];

export const FOOTER_MASCOTS: FooterMascotItem[] = [
	{
		id: "peek-1",
		name: "波奇酱",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/peek-1.webp",
		morning: "早、早安……从纸箱里探头祝你今天写代码顺顺利利！",
		afternoon: "下午茶时间可以在这里安静听完一整盘 A 面卡带……",
		evening: "傍晚的排练结束啦，今天逛小店辛苦咯~",
		night: "已经很晚啦，戴着耳机听完这首歌就早点休息吧……",
	},
	{
		id: "peek-2",
		name: "虹夏",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/peek-2.webp",
		morning: "早安！推开杂货铺木门，今天也要元气满满哦~",
		afternoon: "开源项目货架上的 Live Photo Box 和 Playlist Out 都超赞！",
		evening: "黄昏的灯串亮起来了，谢谢你一路逛到页脚！",
		night: "留了一盏暖黄色试听灯给你，晚安好梦 ♪",
	},
	{
		id: "peek-3",
		name: "山田凉",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/peek-3.webp",
		morning: "早上好。刚淘到一张冷门独立黑胶，要顺路试听吗？",
		afternoon: "茶室点歌台随时开着，去和大家交换歌单吧。",
		evening: "天色暗下来时，低音贝斯听起来格外温柔。",
		night: "深夜戴耳机听鎖那的曲子，是最安静的时刻。",
	},
	{
		id: "peek-4",
		name: "喜多郁代",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/peek-4.webp",
		morning: "早安呀！今天也要闪闪发光地开启新一天 ✨",
		afternoon: "上面的木质幸运签抽过没？会顺手推荐 BGM 哦！",
		evening: "临走前要不要去留言板贴一张你的手账小纸条呀？",
		night: "星星都出来啦，明天也要常来杂货铺逛逛哦~",
	},
	{
		id: "peek-5",
		name: "平泽唯",
		anime: "轻音少女！",
		src: "/assets/decor/footer/peek-5.webp",
		morning: "早安！先吃一块蜂蜜吐司再翻开今天的手账吧~",
		afternoon: "拨片拿好啦！点一下旁边的黄铜小按铃，大家会一起探头哦~",
		evening: "今天的放学后茶会圆满结束，明天见！",
		night: "把吉太盖好小被子，你也快去盖被子睡吧~",
	},
	{
		id: "peek-6",
		name: "井芹仁菜",
		anime: "Girls Band Cry",
		src: "/assets/decor/footer/peek-6.webp",
		morning: "早上好！戴上耳机，把今天想做的事一口气拿下！",
		afternoon: "点下面的 RSS 或 Atom 订阅，就不会错过新上架的随笔啦！",
		evening: "忙碌了一整天，听首摇滚把烦恼全都震散吧 ♪",
		night: "夜深了就把音量调柔一点，晚安，下次再见！",
	},
];
