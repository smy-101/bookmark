/**
 * WSL ↔ Windows 互操作：冒烟脚本跑在 WSL 里，Edge 跑在 Windows 侧。
 *
 * 前置事实（spec「Further Notes」）：WSL2、镜像网络（WSL 与 Windows 共享 localhost，CDP 端口可直连）、
 * Windows 侧 Edge 可用 `--load-extension` 加载 WSL 构建产物的 UNC 路径。
 */
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Windows 侧 Edge 的默认位置；可用环境变量 EDGE_PATH 覆盖（Windows 路径或 WSL 路径）。 */
export const DEFAULT_EDGE_PATH = String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`;

const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
/** 跑 Windows 命令时用它当 cwd，免得 cmd/PowerShell 抱怨 UNC 路径不能当当前目录。 */
const WINDOWS_ROOT = '/mnt/c';

/** 冒烟脚本只能在 WSL 里跑；缺了它就给出明确提示而不是莫名其妙的失败。 */
export function requireWslDistroName(): string {
  const name = process.env['WSL_DISTRO_NAME'];
  if (name === undefined || name === '') {
    throw new Error('WSL_DISTRO_NAME 未设置：npm run smoke 只能在 WSL 发行版内运行。');
  }
  return name;
}

/** WSL 绝对路径 → `\\wsl.localhost\<发行版>\...`，Windows 侧的 Edge 用它读构建产物。 */
export function toUncPath(wslPath: string, distroName: string): string {
  return `\\\\wsl.localhost\\${distroName}\\${wslPath.replace(/^\//, '').replaceAll('/', '\\')}`;
}

function isWindowsPath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

/** Windows 路径 → WSL 路径；已经是 WSL 路径就原样返回。 */
export async function toWslPath(value: string): Promise<string> {
  if (!isWindowsPath(value)) return value;
  const { stdout } = await execFileAsync('wslpath', ['-u', value], { encoding: 'utf8' });
  return stdout.trim();
}

/** 解析 Edge 可执行文件（EDGE_PATH 可覆盖），返回 WSL 侧路径。 */
export async function resolveEdgeExecutable(rawPath: string): Promise<string> {
  return toWslPath(rawPath);
}

export interface WindowsTempDir {
  /** Windows 形式，用来传给 Edge 和 PowerShell。 */
  win: string;
  /** WSL 形式，用来读写文件。 */
  wsl: string;
}

/** Windows 的 `%TEMP%`（没有结尾的反斜杠）。 */
export async function windowsTempDir(): Promise<WindowsTempDir> {
  const out = await runPowerShell('[Console]::OutputEncoding=[Text.Encoding]::UTF8; Write-Output ([IO.Path]::GetTempPath())');
  const win = out.trim().replace(/[\\/]+$/, '');
  if (!isWindowsPath(win)) throw new Error(`Windows 临时目录格式不对：${JSON.stringify(out)}`);
  return { win, wsl: await toWslPath(win) };
}

async function runPowerShell(script: string, timeoutMs = 60_000): Promise<string> {
  const { stdout } = await execFileAsync(
    POWERSHELL,
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { cwd: WINDOWS_ROOT, encoding: 'utf8', timeout: timeoutMs },
  );
  return stdout;
}

/** 启动 Edge 并立刻脱手：不继承 stdio、不阻塞事件循环，进程由脚本结束前显式清理。 */
export function launchEdge(executable: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [...args], { stdio: 'ignore', detached: true });
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
    child.once('error', (error) => {
      reject(new Error(`无法启动 Edge（${executable}）：${error.message}`));
    });
  });
}

/**
 * 只结束命令行里带着某个特征串（专用 user-data-dir）的进程，绝不碰用户自己的 Edge / Chrome。
 * 返回被结束的 PID。
 */
export async function killProcessesWith(executable: string, needle: string): Promise<number[]> {
  const processName = executable.replace(/\\/g, '/').split('/').pop() ?? 'msedge.exe';
  const escapedNeedle = needle.replaceAll("'", "''");
  const script = [
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    `$needle='${escapedNeedle}'`,
    `$procs = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq '${processName}' -and $_.CommandLine -and $_.CommandLine.Contains($needle) }`,
    '$procs | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; Write-Output $_.ProcessId } catch {} }',
  ].join('; ');
  const out = await runPowerShell(script);
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\d+$/.test(line))
    .map(Number);
}
