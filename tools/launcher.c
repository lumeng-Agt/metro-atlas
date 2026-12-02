#define UNICODE
#define _UNICODE
#include <windows.h>
#include <wchar.h>

/* Windows GUI shim: Chromium can reject an elevated sandbox before main.cjs
   executes. Supply the switch before loading Electron, even on a direct click. */
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE previous,LPWSTR arguments,int show){
    wchar_t directory[32768],runtime[32768],command[65536];
    DWORD length=GetModuleFileNameW(NULL,directory,32768);
    if(!length||length>=32768)return 1;
    wchar_t *slash=wcsrchr(directory,L'\\');
    if(!slash)return 1;
    *slash=0;
    if(swprintf(runtime,32768,L"%ls\\ShenzhenSubwayBuilder.Runtime.exe",directory)<0)return 1;
    if(swprintf(command,65536,L"\"%ls\" --no-sandbox %ls",runtime,arguments)<0)return 1;
    STARTUPINFOW startup={0};startup.cb=sizeof(startup);
    PROCESS_INFORMATION process={0};
    if(!CreateProcessW(runtime,command,NULL,NULL,FALSE,0,NULL,directory,&startup,&process)){
        MessageBoxW(NULL,L"无法启动游戏。请完整解压免安装包，保留 Runtime.exe 与 resources 文件夹。",L"造一座地铁：深圳",MB_OK|MB_ICONERROR);
        return 1;
    }
    CloseHandle(process.hThread);
    WaitForSingleObject(process.hProcess,INFINITE);
    DWORD code=0;GetExitCodeProcess(process.hProcess,&code);CloseHandle(process.hProcess);
    return (int)code;
}
