---
name: 데스크톱 앱
agents: security, stability, performance, second
match: ["']electron["']|\b(from|import)\s+(PySide\d|PyQt\d|tkinter|customtkinter)\b
---

- Electron: `contextIsolation`과 `sandbox`를 끄거나 `nodeIntegration`을 켠 창, 화면에서 온 경로와 명령을 확인하지 않는 IPC, `ipcRenderer`를 통째로 내보낸 preload, 아무 주소나 여는 `openExternal`, 외부 페이지 이동을 막지 않는 창.
- PySide·PyQt: 작업 스레드에서 직접 고치는 화면, 주 스레드의 긴 작업, 참조가 없어 사라지는 창과 스레드, 시그널이 여러 번 연결되는 곳.
- Tkinter: `mainloop`를 막는 작업, `after` 정리, 사라지는 이미지 참조.
- 설정과 자료를 설치 폴더에 쓰는 곳, 개발자 컴퓨터의 절대 경로, 한글과 공백이 있는 경로, 쓰는 도중 꺼졌을 때 깨지는 파일, 묶은 실행 파일에서 달라지는 자원 경로.
