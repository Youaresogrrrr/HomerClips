import koffi from 'koffi';

// Read-only calls. HomerClips never opens a game's memory nor injects anything in it.
const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const dwmapi = koffi.load('dwmapi.dll');

koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
koffi.struct('POINT', { x: 'int32', y: 'int32' });
koffi.struct('PROCESSENTRY32W', {
  dwSize: 'uint32', cntUsage: 'uint32', th32ProcessID: 'uint32', th32DefaultHeapID: 'uintptr',
  th32ModuleID: 'uint32', cntThreads: 'uint32', th32ParentProcessID: 'uint32', pcPriClassBase: 'int32',
  dwFlags: 'uint32', szExeFile: koffi.array('char16', 260, 'String'),
});

const GetForegroundWindow = user32.func('intptr __stdcall GetForegroundWindow()');
const GetTopWindow = user32.func('intptr __stdcall GetTopWindow(intptr hwnd)');
const GetWindow = user32.func('intptr __stdcall GetWindow(intptr hwnd, uint32 cmd)');
const IsWindow = user32.func('bool __stdcall IsWindow(intptr hwnd)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr hwnd)');
const IsIconic = user32.func('bool __stdcall IsIconic(intptr hwnd)');
const GetClientRect = user32.func('bool __stdcall GetClientRect(intptr hwnd, _Out_ RECT *rect)');
const ClientToScreen = user32.func('bool __stdcall ClientToScreen(intptr hwnd, _Inout_ POINT *point)');
const GetWindowLongW = user32.func('int32 __stdcall GetWindowLongW(intptr hwnd, int32 index)');
const GetWindowThreadProcessId = user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr hwnd, _Out_ uint32 *pid)');
const MonitorFromWindow = user32.func('intptr __stdcall MonitorFromWindow(intptr hwnd, uint32 flags)');
const MonitorFromPoint = user32.func('intptr __stdcall MonitorFromPoint(POINT pt, uint32 flags)');
const DwmGetWindowAttribute = dwmapi.func('int32 __stdcall DwmGetWindowAttribute(intptr hwnd, uint32 attr, _Out_ uint32 *value, uint32 size)');
const OpenProcess = kernel32.func('intptr __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)');
const CloseHandle = kernel32.func('bool __stdcall CloseHandle(intptr handle)');
const QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr process, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)');
const CreateToolhelp32Snapshot = kernel32.func('intptr __stdcall CreateToolhelp32Snapshot(uint32 flags, uint32 pid)');
const Process32FirstW = kernel32.func('bool __stdcall Process32FirstW(intptr snapshot, _Inout_ PROCESSENTRY32W *entry)');
const Process32NextW = kernel32.func('bool __stdcall Process32NextW(intptr snapshot, _Inout_ PROCESSENTRY32W *entry)');

const GW_HWNDNEXT = 2;
const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x80;
const DWMWA_CLOAKED = 14;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TH32CS_SNAPPROCESS = 2;

export interface WindowInfo { hwnd: number; pid: number; width: number; height: number; minimized: boolean }

export const foregroundWindow = (): number => Number(GetForegroundWindow());
export const windowExists = (hwnd: number): boolean => IsWindow(hwnd);
export const isMinimized = (hwnd: number): boolean => IsIconic(hwnd);
export const monitorOfWindow = (hwnd: number): number => Number(MonitorFromWindow(hwnd, 2));
export const monitorAt = (x: number, y: number): number => Number(MonitorFromPoint({ x, y }, 2));

export function clientSize(hwnd: number) {
  const rect = {} as { right: number; bottom: number };
  return GetClientRect(hwnd, rect) ? { width: rect.right, height: rect.bottom } : { width: 0, height: 0 };
}

/** Centre of the picture area, in screen pixels. */
export function clientCenter(hwnd: number) {
  const { width, height } = clientSize(hwnd);
  const corner = { x: 0, y: 0 };
  if (!width || !height || !ClientToScreen(hwnd, corner)) return null;
  return { x: corner.x + Math.floor(width / 2), y: corner.y + Math.floor(height / 2) };
}

export function windowPid(hwnd: number): number {
  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);
  return pid[0];
}

/** Top-level windows a person can see, front to back. */
export function listWindows(): WindowInfo[] {
  const windows: WindowInfo[] = [];
  let hwnd = Number(GetTopWindow(0));
  // The z-order can change during the walk, hence the hard limit.
  for (let i = 0; hwnd && i < 4000; i++) {
    if (IsWindowVisible(hwnd) && !(GetWindowLongW(hwnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW)) {
      const cloaked = [0];
      DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, cloaked, 4);
      if (!cloaked[0]) windows.push({ hwnd, pid: windowPid(hwnd), minimized: IsIconic(hwnd), ...clientSize(hwnd) });
    }
    hwnd = Number(GetWindow(hwnd, GW_HWNDNEXT));
  }
  return windows;
}

/** Full path of a process, or just its file name when the system refuses the path. */
export function processPath(pid: number): string {
  const handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (handle) {
    try {
      const buffer = new Uint16Array(1024);
      const size = [buffer.length];
      if (QueryFullProcessImageNameW(handle, 0, buffer, size)) return Buffer.from(buffer.buffer, 0, size[0] * 2).toString('utf16le');
    } finally {
      CloseHandle(handle);
    }
  }
  return processName(pid);
}

function processName(pid: number): string {
  const snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (Number(snapshot) === -1) return '';
  try {
    const entry = { dwSize: koffi.sizeof('PROCESSENTRY32W'), szExeFile: '' } as Record<string, unknown>;
    for (let ok = Process32FirstW(snapshot, entry); ok; ok = Process32NextW(snapshot, entry)) {
      if (entry.th32ProcessID === pid) return String(entry.szExeFile);
    }
  } finally {
    CloseHandle(snapshot);
  }
  return '';
}
