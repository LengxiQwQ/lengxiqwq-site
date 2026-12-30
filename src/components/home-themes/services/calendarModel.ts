import type { MacaronActivityEntry } from "../macaron/types";

export interface HeatmapCell {
	date: string;
	count: number;
	level: 0 | 1 | 2 | 3 | 4;
	titles: string[];
	future: boolean;
}

export interface MonthCalendarCell {
	day: number | null;
	dateKey: string;
	count: number;
	isToday: boolean;
}

export interface MonthCalendarModel {
	label: string;
	cells: MonthCalendarCell[];
}

export interface TodayInfo {
	day: string;
	ym: string;
	weekday: string;
}

export interface SiteDateParts {
	year: number;
	month: number; // 1-12
	day: number; // 1-31
	weekdayIndex: number; // 0 (Sun) - 6 (Sat)
}

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAY_EN_MAP: Record<string, number> = {
	Sun: 0,
	Mon: 1,
	Tue: 2,
	Wed: 3,
	Thu: 4,
	Fri: 5,
	Sat: 6,
};

/**
 * 在 SSR（可能运行于 UTC CI）与浏览器端（UTC+8 等任意时区）生成严格一致的站点日历日期，
 * 彻底杜绝跨日/跨时区引发的 Svelte 5 hydration mismatch。
 */
export function getSiteDateParts(
	referenceDate: Date = new Date(),
	timeZone = "Asia/Shanghai",
): SiteDateParts {
	try {
		const parts = new Intl.DateTimeFormat("en-US", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			weekday: "short",
		}).formatToParts(referenceDate);
		let year = 0;
		let month = 0;
		let day = 0;
		let weekdayIndex = 0;
		for (const p of parts) {
			if (p.type === "year") year = Number.parseInt(p.value, 10);
			else if (p.type === "month") month = Number.parseInt(p.value, 10);
			else if (p.type === "day") day = Number.parseInt(p.value, 10);
			else if (p.type === "weekday") {
				weekdayIndex = WEEKDAY_EN_MAP[p.value] ?? 0;
			}
		}
		if (year > 1970 && month >= 1 && day >= 1) {
			return { year, month, day, weekdayIndex };
		}
	} catch {
		// fallback to local parts
	}
	return {
		year: referenceDate.getFullYear(),
		month: referenceDate.getMonth() + 1,
		day: referenceDate.getDate(),
		weekdayIndex: referenceDate.getDay(),
	};
}

export function getSiteTodayDotStamp(
	referenceDate: Date = new Date(),
	timeZone = "Asia/Shanghai",
): string {
	const { year, month, day } = getSiteDateParts(referenceDate, timeZone);
	return `${year}.${String(month).padStart(2, "0")}.${String(day).padStart(2, "0")}`;
}

export function getSiteCurrentYear(
	referenceDate: Date = new Date(),
	timeZone = "Asia/Shanghai",
): number {
	return getSiteDateParts(referenceDate, timeZone).year;
}

export function getSiteRunningDays(
	siteStartDate = "2026-09-19",
	referenceDate: Date = new Date(),
	timeZone = "Asia/Shanghai",
): number {
	const { year, month, day } = getSiteDateParts(referenceDate, timeZone);
	const todayUtc = Date.UTC(year, month - 1, day);
	const [sy, sm, sd] = (siteStartDate || "2026-09-19")
		.split("-")
		.map((v) => Number.parseInt(v, 10));
	const startUtc =
		Number.isFinite(sy) && Number.isFinite(sm) && Number.isFinite(sd)
			? Date.UTC(sy, sm - 1, sd)
			: Date.UTC(2026, 8, 19);
	const diff = Math.floor((todayUtc - startUtc) / (1000 * 60 * 60 * 24));
	return Math.max(1, diff + 1);
}

/** 计算最近 totalWeeks 周的站点更新热力图矩阵（纯函数，全主题共享，跨时区同构安全） */
export function buildHeatmapWeeks(
	activityMap: Record<string, MacaronActivityEntry>,
	totalWeeks = 15,
	referenceDate: Date = new Date(),
	timeZone = "Asia/Shanghai",
): HeatmapCell[][] {
	const { year, month, day, weekdayIndex } = getSiteDateParts(
		referenceDate,
		timeZone,
	);
	const todayUtc = Date.UTC(year, month - 1, day);
	const startOffsetDays = totalWeeks * 7 - 1 + (6 - weekdayIndex);
	const startUtc = todayUtc - startOffsetDays * 86_400_000;

	const weeks: HeatmapCell[][] = [];
	let cursorUtc = startUtc;

	for (let w = 0; w < totalWeeks; w++) {
		const col: HeatmapCell[] = [];
		for (let d = 0; d < 7; d++) {
			const dt = new Date(cursorUtc);
			const y = dt.getUTCFullYear();
			const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
			const dd = String(dt.getUTCDate()).padStart(2, "0");
			const key = `${y}-${m}-${dd}`;
			const entry = activityMap[key];
			const count = entry?.count ?? 0;
			const level: 0 | 1 | 2 | 3 | 4 =
				count <= 0
					? 0
					: count === 1
						? 1
						: count === 2
							? 2
							: count === 3
								? 3
								: 4;
			col.push({
				date: key,
				count,
				level,
				titles: entry?.titles ?? [],
				future: cursorUtc > todayUtc,
			});
			cursorUtc += 86_400_000;
		}
		weeks.push(col);
	}
	return weeks;
}

/** 计算当前月份的网格日历模型（跨时区同构安全） */
export function buildMonthCalendar(
	activityMap: Record<string, MacaronActivityEntry>,
	referenceDate: Date = new Date(),
	timeZone = "Asia/Shanghai",
): MonthCalendarModel {
	const {
		year,
		month,
		day: todayDate,
	} = getSiteDateParts(referenceDate, timeZone);
	const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
	const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

	const cells: MonthCalendarCell[] = [];
	for (let i = 0; i < firstDay; i++) {
		cells.push({ day: null, dateKey: "", count: 0, isToday: false });
	}
	for (let d = 1; d <= daysInMonth; d++) {
		const key = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
		cells.push({
			day: d,
			dateKey: key,
			count: activityMap[key]?.count ?? 0,
			isToday: d === todayDate,
		});
	}

	return {
		label: `${year} 年 ${month} 月`,
		cells,
	};
}

/** 获取当日台历头标信息（跨时区同构安全） */
export function getTodayInfo(
	referenceDate: Date = new Date(),
	timeZone = "Asia/Shanghai",
): TodayInfo {
	const { year, month, day, weekdayIndex } = getSiteDateParts(
		referenceDate,
		timeZone,
	);
	return {
		day: String(day).padStart(2, "0"),
		ym: `${year} · ${String(month).padStart(2, "0")}月`,
		weekday: WEEKDAYS_ZH[weekdayIndex] ?? "周日",
	};
}

/** 汇总热力图范围内实际更新次数 */
export function countRecentHeatmapEntries(weeks: HeatmapCell[][]): number {
	let total = 0;
	for (const week of weeks) {
		for (const cell of week) {
			if (!cell.future) total += cell.count;
		}
	}
	return total;
}
