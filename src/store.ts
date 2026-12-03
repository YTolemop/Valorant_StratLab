import { create } from "zustand";
import { openDB } from "idb";
import { loadMapData } from "./map-data";
import {
  applyCommands,
  inverseCommands,
  createBlankBoard,
  BoardSchema,
  type Board,
  type Command,
  type Tool,
  type Team,
} from "./domain";
let socket: WebSocket | undefined;
let saveTimer: ReturnType<typeof setTimeout>;
let database: ReturnType<typeof openDB> | undefined;
let loadGeneration = 0;
function getDatabase() {
  return (database ??= openDB("tactical-lab", 1, {
    upgrade(db) {
      db.createObjectStore("plans");
    },
  }));
}
type State = {
  board: Board;
  selected: string | null;
  tool: Tool;
  team: Team;
  agentKey: string;
  abilitySlot: string;
  mode: "2d" | "3d";
  status: string;
  notice: string;
  room: string;
  connected: boolean;
  peers: number;
  past: Command[][];
  future: Command[][];
  set: (s: Partial<State>) => void;
  run: (c: Command[]) => boolean;
  undo: () => void;
  redo: () => void;
  load: (b: unknown, options?: { saveDraft?: boolean }) => void;
  join: (code: string) => void;
  leave: () => void;
};
function save(board: Board) {
  // Recovery mirror is synchronous: reloads cannot outrun the IndexedDB debounce.
  try {
    localStorage.setItem("tactical-lab-recovery", JSON.stringify(board));
  } catch {
    /* IndexedDB remains the primary store. */
  }
  clearTimeout(saveTimer);
  useBoard.setState({ status: "儲存中…" });
  saveTimer = setTimeout(() => {
    const report = (status: string) => {
      if (useBoard.getState().board === board) useBoard.setState({ status });
    };
    getDatabase()
      .then((db) => db.put("plans", board, "draft"))
      .then(() => report("草稿已存於此瀏覽器"))
      .catch(() => report("本機儲存失敗，請匯出 JSON"));
  }, 400);
}
export const useBoard = create<State>((set, get) => ({
  board: createBlankBoard(),
  selected: null,
  tool: "select",
  team: "attack",
  agentKey: "Omen",
  abilitySlot: "Ability2",
  mode: "2d",
  status: "尚未編輯",
  notice: "",
  room: "",
  connected: false,
  peers: 0,
  past: [],
  future: [],
  set,
  run(commands) {
    const s = get();
    if (s.room && !s.connected) {
      set({ notice: "連線中斷，請重新加入或離開房間後編輯" });
      return false;
    }
    try {
      const inverse = inverseCommands(s.board, commands);
      const board = applyCommands(s.board, commands);
      set({
        board,
        past: s.room ? [] : [...s.past, inverse].slice(-50),
        future: [],
      });
      save(board);
      if (s.room)
        socket?.send(
          JSON.stringify({
            type: "commands",
            commands,
            opId: crypto.randomUUID(),
          }),
        );
      return true;
    } catch (e) {
      set({ notice: e instanceof Error ? e.message : "操作失敗" });
      return false;
    }
  },
  undo() {
    const s = get();
    if (s.room || !s.past.length) return;
    const c = s.past.at(-1)!;
    const inverse = inverseCommands(s.board, c, true);
    const board = applyCommands(s.board, c, true);
    set({ board, past: s.past.slice(0, -1), future: [...s.future, inverse] });
    save(board);
  },
  redo() {
    const s = get();
    if (s.room || !s.future.length) return;
    const c = s.future.at(-1)!;
    const inverse = inverseCommands(s.board, c, true);
    const board = applyCommands(s.board, c, true);
    set({ board, future: s.future.slice(0, -1), past: [...s.past, inverse] });
    save(board);
  },
  load(b, { saveDraft = true } = {}) {
    const generation = ++loadGeneration;
    const reportError = () => {
      if (generation === loadGeneration)
        set({ notice: "無法載入地圖或戰術檔案" });
    };
    try {
      const board = BoardSchema.parse(b);
      const apply = () => {
        if (generation !== loadGeneration) return;
        get().leave();
        set({ board, past: [], future: [], selected: null, mode: "2d" });
        if (saveDraft) save(board);
        else set({ status: "尚未編輯" });
      };
      const pending = loadMapData(board.mapId);
      if (pending) {
        set({ notice: "載入地圖資料中…" });
        void pending.then(apply, reportError);
      } else apply();
    } catch {
      reportError();
    }
  },
  join(input) {
    const code = input.trim();
    if (!/^\d{6}$/.test(code)) {
      set({ notice: "請輸入 6 碼數字房號" });
      return;
    }
    ++loadGeneration;
    socket?.close();
    set({
      room: code,
      connected: false,
      notice: "連接房間中…",
      past: [],
      future: [],
    });
    const ws = new WebSocket(
      `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/collab?room=${code}`,
    );
    socket = ws;
    let snapshots = Promise.resolve();
    ws.onmessage = (ev) => {
      snapshots = snapshots
        .then(async () => {
          if (socket !== ws) return;
          const m = JSON.parse(ev.data);
          if (m.type === "snapshot") {
            const board = BoardSchema.parse(m.board);
            const pending = loadMapData(board.mapId);
            if (pending) await pending;
            if (socket !== ws || ws.readyState !== WebSocket.OPEN) return;
            const switchedMap = get().board.mapId !== board.mapId;
            set({
              board,
              connected: true,
              peers: m.peers,
              notice: "",
              ...(switchedMap ? { selected: null, mode: "2d" as const } : {}),
            });
            save(board);
          }
          if (m.type === "error") {
            if (m.board) set({ board: BoardSchema.parse(m.board) });
            set({ notice: m.message });
          }
        })
        .catch(() => {
          if (socket === ws) set({ notice: "無法載入房間的地圖資料" });
        });
    };
    ws.onclose = () => {
      if (socket === ws)
        set({
          connected: false,
          notice: "房間連線已中斷，可重新加入；目前內容仍保留",
        });
    };
    ws.onerror = () => set({ notice: "無法連線到共編服務" });
  },
  leave() {
    const ws = socket;
    socket = undefined;
    ws?.close();
    set({
      room: "",
      connected: false,
      peers: 0,
      notice: "",
      past: [],
      future: [],
    });
  },
}));
export async function readDraft(): Promise<Board | null> {
  try {
    const recovery = localStorage.getItem("tactical-lab-recovery");
    if (recovery) return BoardSchema.parse(JSON.parse(recovery));
  } catch {
    /* Fall back to the IndexedDB draft when the recovery copy is unavailable. */
  }
  const draft = await (await getDatabase()).get("plans", "draft");
  const parsed = BoardSchema.safeParse(draft);
  return parsed.success ? parsed.data : null;
}
export async function saveNamed() {
  const b = useBoard.getState().board;
  await (
    await getDatabase()
  ).put("plans", { ...b, id: crypto.randomUUID() }, "saved:" + Date.now());
}
export async function listSaved(): Promise<Board[]> {
  const db = await getDatabase();
  const keys = await db.getAllKeys("plans");
  const list = await Promise.all(
    keys
      .filter((k) => String(k).startsWith("saved:"))
      .map((k) => db.get("plans", k)),
  );
  return list.reverse();
}
