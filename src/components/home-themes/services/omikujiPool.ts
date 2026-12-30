export interface OmikujiEntry {
	rank: string;
	flavor: string;
	tone: "pink" | "mint" | "lemon" | "lavender";
	poem: string;
	good: string;
	avoid: string;
	trackIdx: number;
}

export const ZAKKA_GIFTS: readonly string[] = [
	"草莓奶油大福 ×1",
	"冰镇波子汽水 ×1",
	"无 Bug 护身符 ×1",
	"热腾腾小笼包 ×1",
	"手撕和纸胶带 ×1",
	"限定角色贴纸 ×1",
	"伯爵红茶茶包 ×1",
] as const;

export const OMIKUJI_POOL: readonly OmikujiEntry[] = [
	{
		rank: "大吉",
		flavor: "草莓奶昔",
		tone: "pink",
		poem: "晴风拂过手账扉页，今日灵感像波子汽水一样咕噜冒泡。",
		good: "写新功能 · 逛独立博客",
		avoid: "忘记 Ctrl+S",
		trackIdx: 0,
	},
	{
		rank: "超吉",
		flavor: "蜂蜜柠檬",
		tone: "lemon",
		poem: "推门便逢好天气，折腾已久的小难题今天会迎刃而解！",
		good: "打包发布 · 奖励甜点",
		avoid: "过度重构",
		trackIdx: 1,
	},
	{
		rank: "中吉",
		flavor: "薄荷苏打",
		tone: "mint",
		poem: "午后热茶与音乐相伴，慢慢来反而比着急走得更远。",
		good: "茶室听歌 · 整理书签",
		avoid: "熬夜调样式",
		trackIdx: 2,
	},
	{
		rank: "微甜吉",
		flavor: "芋泥薰衣草",
		tone: "lavender",
		poem: "书桌角落藏着一颗草莓糖，仔细翻找就能遇见小确幸。",
		good: "给友邻留言 · 拍张照片",
		avoid: "空腹写代码",
		trackIdx: 3,
	},
	{
		rank: "大吉",
		flavor: "抹茶牛奶",
		tone: "mint",
		poem: "微风与猫耳同时上线，今天的每一次提交都会一路绿灯。",
		good: "尝试新点子 · 喝杯奶茶",
		avoid: "不备份就删库",
		trackIdx: 4,
	},
	{
		rank: "小吉",
		flavor: "白桃汽水",
		tone: "pink",
		poem: "把今天的心情折进手账页，哪怕平淡也值得被认真收藏。",
		good: "听吉他弹唱 · 早睡半小时",
		avoid: "内耗纠结",
		trackIdx: 5,
	},
] as const;

export function pickRandomOmikuji(prev?: OmikujiEntry | null): OmikujiEntry {
	if (OMIKUJI_POOL.length <= 1) return OMIKUJI_POOL[0];
	let idx = Math.floor(Math.random() * OMIKUJI_POOL.length);
	if (prev && OMIKUJI_POOL[idx]?.poem === prev.poem) {
		idx = (idx + 1) % OMIKUJI_POOL.length;
	}
	return OMIKUJI_POOL[idx] ?? OMIKUJI_POOL[0];
}
