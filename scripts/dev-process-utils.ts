import { execSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export interface DevServerLockData {
	pid: number;
	wrapperPid?: number;
	port: number;
	startTime: string;
	cwd: string;
}

export interface StopDevServerResult {
	stoppedPids: number[];
	portReleased: boolean;
}

export interface DevServerStatus {
	running: boolean;
	pid?: number;
	port?: number;
	startTime?: string;
	reason?: string;
}

const LOCK_FILE = path.resolve(".dev.lock");
const ASTRO_LOCK_FILE = path.resolve(".astro/dev.json");

/**
 * 检查指定操作系统进程是否存活
 */
export function isProcessAlive(pid: number): boolean {
	if (!pid || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (err: unknown) {
		// EPERM 表示进程存在但当前用户没有信号发送权限，说明进程依然存活
		return (
			typeof err === "object" &&
			err !== null &&
			"code" in err &&
			(err as { code: string }).code === "EPERM"
		);
	}
}

/**
 * 尝试通过 TCP 探测指定端口是否处于监听状态
 */
export function isPortListening(
	port: number,
	host = "127.0.0.1",
	timeoutMs = 300,
): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = new net.Socket();
		let hasResolved = false;

		const finish = (result: boolean) => {
			if (!hasResolved) {
				hasResolved = true;
				socket.destroy();
				resolve(result);
			}
		};

		socket.setTimeout(timeoutMs);
		socket.once("connect", () => finish(true));
		socket.once("timeout", () => finish(false));
		socket.once("error", () => finish(false));

		try {
			socket.connect(port, host);
		} catch {
			finish(false);
		}
	});
}

/**
 * 同时探测 IPv4 (127.0.0.1) 和 IPv6 (::1)
 */
export async function isPortOpenDualStack(
	port: number,
	timeoutMs = 300,
): Promise<boolean> {
	const [v4, v6] = await Promise.all([
		isPortListening(port, "127.0.0.1", timeoutMs),
		isPortListening(port, "::1", timeoutMs),
	]);
	return v4 || v6;
}

/**
 * 在 Windows 平台下尝试根据端口查询占用进程的 PID
 */
function findPidByPortWindows(port: number): number | undefined {
	try {
		const output = execSync(
			`powershell -NoProfile -Command "(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue).OwningProcess"`,
			{ encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 },
		).trim();
		const p = Number.parseInt(output, 10);
		return Number.isInteger(p) && p > 0 ? p : undefined;
	} catch {
		return undefined;
	}
}

/**
 * 获取当前记录的开发服务器锁
 */
export function readDevLock(): DevServerLockData | null {
	if (!fs.existsSync(LOCK_FILE)) return null;
	try {
		const raw = fs.readFileSync(LOCK_FILE, "utf8");
		const data = JSON.parse(raw) as DevServerLockData;
		return data;
	} catch {
		return null;
	}
}

/**
 * 写入开发服务器锁文件
 */
export function acquireDevLock(
	port = 4321,
	pid: number = process.pid,
): DevServerLockData {
	const data: DevServerLockData = {
		pid,
		port,
		startTime: new Date().toISOString(),
		cwd: process.cwd(),
	};
	try {
		fs.writeFileSync(LOCK_FILE, JSON.stringify(data, null, 2), "utf8");
	} catch (err) {
		console.warn("[dev:guard] ⚠️ 写入锁文件失败:", err);
	}
	return data;
}

/**
 * 释放开发服务器锁文件
 */
export function releaseDevLock(pid?: number): void {
	if (!fs.existsSync(LOCK_FILE)) return;
	try {
		if (pid) {
			const lock = readDevLock();
			if (lock && lock.pid !== pid) {
				return; // 不是当前进程持有的锁，不予删除
			}
		}
		fs.unlinkSync(LOCK_FILE);
	} catch {
		// 忽略删除异常
	}
}

/**
 * 检查指定 PID 是否确实是当前项目的 Astro / Node 开发进程
 * 防止 Windows/OS 重启或异常退出后 PID 被其他系统/无关进程复用导致误报
 */
function isAstroNodeProcess(pid: number): boolean {
	if (!isProcessAlive(pid)) return false;
	try {
		if (process.platform === "win32") {
			const output = execSync(
				`powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' -ErrorAction SilentlyContinue; if ($p) { Write-Output ($p.Name + '||' + $p.CommandLine) }"`,
				{
					encoding: "utf8",
					stdio: ["ignore", "pipe", "ignore"],
					timeout: 3000,
				},
			).trim();
			if (!output) return false;
			const [name = "", cmdLine = ""] = output.split("||");
			return /^node(\.exe)?$/i.test(name.trim()) && /\bastro\b/i.test(cmdLine);
		}
		const output = execSync(`ps -p ${pid} -o comm=,args=`, {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 3000,
		}).trim();
		return /\bnode\b/i.test(output) && /\bastro\b/i.test(output);
	} catch {
		return false;
	}
}

/**
 * 安全清理陈旧的 Astro 原生锁文件 .astro/dev.json
 */
function releaseAstroLock(): void {
	if (!fs.existsSync(ASTRO_LOCK_FILE)) return;
	try {
		fs.unlinkSync(ASTRO_LOCK_FILE);
	} catch {
		// 忽略删除异常
	}
}

function getProcessParentPidWindows(pid: number): number | undefined {
	try {
		const output = execSync(
			`powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' -ErrorAction SilentlyContinue; if ($p) { Write-Output $p.ParentProcessId }"`,
			{ encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 },
		).trim();
		const parsed = Number.parseInt(output, 10);
		return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
	} catch {
		return undefined;
	}
}

function collectCurrentAncestorPids(maxDepth = 8): Set<number> {
	const ancestors = new Set<number>([process.pid]);
	if (typeof process.ppid === "number" && process.ppid > 0) {
		ancestors.add(process.ppid);
	}
	if (process.platform !== "win32") return ancestors;
	let cursor = process.ppid;
	for (let i = 0; i < maxDepth && cursor && cursor > 0; i++) {
		const parent = getProcessParentPidWindows(cursor);
		if (!parent || ancestors.has(parent)) break;
		ancestors.add(parent);
		cursor = parent;
	}
	return ancestors;
}

function findProjectAstroDevPidsWindows(cwd: string): number[] {
	const normalizedCwd = path.resolve(cwd).replace(/'/g, "''");
	const psScript = [
		`$target = '${normalizedCwd}'.ToLowerInvariant()`,
		"Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {",
		"  $_.Name -match '^node(\\.exe)?$' -and $_.CommandLine -and (",
		"    ($_.CommandLine -match '\\bastro\\b' -and $_.CommandLine -match '\\bdev\\b')",
		"  ) -and ($_.CommandLine.ToLowerInvariant().Contains($target) -or $_.CommandLine -match 'lengxiqwq-site')",
		"} | ForEach-Object { $_.ProcessId }",
	].join("; ");
	try {
		const output = execSync(
			`powershell -NoProfile -Command "${psScript.replace(/"/g, '\\"')}"`,
			{ encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 4000 },
		).trim();
		if (!output) return [];
		return output
			.split(/\r?\n/)
			.map((line) => Number.parseInt(line.trim(), 10))
			.filter((pid) => Number.isInteger(pid) && pid > 0);
	} catch {
		return [];
	}
}

function terminatePidTree(pid: number): boolean {
	if (!pid || pid <= 0 || !isProcessAlive(pid)) return false;
	try {
		if (process.platform === "win32") {
			execSync(`taskkill /PID ${pid} /T /F`, {
				stdio: "ignore",
				timeout: 5000,
			});
			return true;
		}
		process.kill(pid, "SIGTERM");
		return true;
	} catch {
		try {
			process.kill(pid, "SIGKILL");
			return true;
		} catch {
			return !isProcessAlive(pid);
		}
	}
}

function sleepMs(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 一键关闭当前项目正在运行的 Astro 开发服务器实例并等待端口释放：
 * - 仅针对本项目的 Astro dev 进程及监听开发端口的 Node/Astro 进程，绝不误杀无关 Node 服务；
 * - 自动排除当前进程及其祖先进程链；
 * - 关闭后轮询确认端口彻底释放，并清理旧锁文件。
 */
export async function stopRunningDevServers(options?: {
	expectedPort?: number;
	excludePids?: number[];
	waitTimeoutMs?: number;
}): Promise<StopDevServerResult> {
	const expectedPort = options?.expectedPort ?? 4321;
	const waitTimeoutMs = options?.waitTimeoutMs ?? 5000;
	const excluded = collectCurrentAncestorPids();
	for (const pid of options?.excludePids ?? []) {
		if (pid > 0) excluded.add(pid);
	}

	const candidatePids = new Set<number>();
	const candidatePorts = new Set<number>([expectedPort]);

	const lock = readDevLock();
	if (lock) {
		if (lock.port) candidatePorts.add(lock.port);
		if (lock.pid > 0 && isAstroNodeProcess(lock.pid)) {
			candidatePids.add(lock.pid);
		}
	}

	if (fs.existsSync(ASTRO_LOCK_FILE)) {
		try {
			const data = JSON.parse(fs.readFileSync(ASTRO_LOCK_FILE, "utf8")) as {
				pid?: number;
				port?: number;
			};
			if (typeof data.port === "number" && data.port > 0) {
				candidatePorts.add(data.port);
			}
			if (typeof data.pid === "number" && isAstroNodeProcess(data.pid)) {
				candidatePids.add(data.pid);
			}
		} catch {
			// ignore malformed astro lock
		}
	}

	if (process.platform === "win32") {
		for (const port of candidatePorts) {
			const portPid = findPidByPortWindows(port);
			if (portPid && isAstroNodeProcess(portPid)) {
				candidatePids.add(portPid);
			}
		}
		for (const pid of findProjectAstroDevPidsWindows(process.cwd())) {
			candidatePids.add(pid);
		}
	}

	// 先覆写 .dev.lock 归属，防止旧 dev.ps1 在子进程被终止后的 finally 阶段误触发 reset-content
	if (
		candidatePids.size > 0 &&
		lock?.wrapperPid &&
		!excluded.has(lock.wrapperPid)
	) {
		acquireDevLock(expectedPort, process.pid);
	}

	const stoppedPids: number[] = [];
	for (const pid of candidatePids) {
		if (excluded.has(pid)) continue;
		if (terminatePidTree(pid)) {
			stoppedPids.push(pid);
		}
	}

	const deadline = Date.now() + waitTimeoutMs;
	let portReleased = !(await isPortOpenDualStack(expectedPort, 200));
	while (!portReleased && Date.now() < deadline) {
		await sleepMs(180);
		portReleased = !(await isPortOpenDualStack(expectedPort, 200));
	}

	if (portReleased) {
		releaseAstroLock();
		if (lock && (!lock.wrapperPid || !excluded.has(lock.wrapperPid))) {
			releaseDevLock();
		}
	}

	return { stoppedPids, portReleased };
}

/**
 * 综合检测是否有 Astro 开发服务器正在运行
 * 检查顺序：
 * 1. 自定义 .dev.lock
 * 2. Astro 原生 .astro/dev.json
 * 3. Dual-stack TCP 网络端口 4321
 */
export async function isDevServerRunning(
	expectedPort = 4321,
): Promise<DevServerStatus> {
	// 1. 优先检查自定义锁文件
	const lock = readDevLock();
	if (lock) {
		const port = lock.port || expectedPort;
		const portActive = await isPortOpenDualStack(port, 200);
		if (portActive || isAstroNodeProcess(lock.pid)) {
			return {
				running: true,
				pid:
					portActive && process.platform === "win32"
						? (findPidByPortWindows(port) ?? lock.pid)
						: lock.pid,
				port,
				startTime: lock.startTime,
				reason: "active_lockfile",
			};
		}

		// 锁文件对应的进程已死亡（或 PID 已被无关进程复用）且端口未被占用，清理残留陈旧锁
		releaseDevLock();
	}

	// 2. 检查 Astro 原生锁文件 .astro/dev.json
	if (fs.existsSync(ASTRO_LOCK_FILE)) {
		try {
			const raw = fs.readFileSync(ASTRO_LOCK_FILE, "utf8");
			const data = JSON.parse(raw);
			if (data && typeof data.pid === "number") {
				const port = data.port || expectedPort;
				const portActive = await isPortOpenDualStack(port, 200);
				if (portActive || isAstroNodeProcess(data.pid)) {
					return {
						running: true,
						pid:
							portActive && process.platform === "win32"
								? (findPidByPortWindows(port) ?? data.pid)
								: data.pid,
						port,
						startTime: data.startedAt,
						reason: "astro_native_lockfile",
					};
				}
			}
			// 端口未监听且锁内 PID 已非 Astro 进程，自动清理陈旧锁文件
			releaseAstroLock();
		} catch {
			// ignore JSON parse error
		}
	}

	// 3. 网络端口探测（检查常用开发端口 4321）
	const portOpen = await isPortOpenDualStack(expectedPort, 200);
	if (portOpen) {
		const pid =
			process.platform === "win32"
				? findPidByPortWindows(expectedPort)
				: undefined;
		return {
			running: true,
			pid,
			port: expectedPort,
			reason: "port_listening",
		};
	}

	return { running: false };
}

/**
 * 安全清理 Astro / Vite 本地构建缓存
 * 🛡️ 运行时保护：当检测到开发服务器正在运行时，坚决禁止删除 .astro，避免引发 404 与 content-assets.mjs 丢失
 */
export async function safeCleanAstroCaches(options?: {
	silent?: boolean;
	force?: boolean;
}): Promise<boolean> {
	const status = await isDevServerRunning();
	if (status.running && !options?.force) {
		if (!options?.silent) {
			console.log(
				`[dev:guard] 🛡️ 检测到 Astro 开发服务器正在运行 (PID: ${status.pid || "未知"}, 端口: ${status.port})，跳过删除 .astro 缓存以保护模块加载器。`,
			);
		}
		return false;
	}

	// 服务器未运行，执行清理
	for (const cacheDir of [
		".astro",
		"node_modules/.astro",
		"node_modules/.vite",
	]) {
		const resolved = path.resolve(cacheDir);
		if (fs.existsSync(resolved)) {
			try {
				fs.rmSync(resolved, { recursive: true, force: true });
			} catch (err) {
				if (!options?.silent) {
					console.warn(`[dev:guard] ⚠️ 清理缓存目录失败 ${cacheDir}:`, err);
				}
			}
		}
	}
	return true;
}
