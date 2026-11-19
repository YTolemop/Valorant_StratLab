import { create } from "zustand";
import { openDB } from "idb";
import {
  applyCommands,
  inverseCommands,
  createDemo,
  BoardSchema,
  type Board,
  type Command,
  type Tool,
  type Team,
} from "./domain";
let socket: WebSocket | undefined;
let saveTimer: ReturnType<typeof setTimeout>;
const database = openDB("tactical-lab", 1, {
  upgrade(db) {
    db.createObjectStore("plans");
  },
});
type State = {
  board: Board;
  ready: boolean;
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
  load: (b: unknown) => void;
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
    database
      .then((db) => db.put("plans", board, "draft"))
      .then(() => useBoard.setState({ status: "已儲存於此瀏覽器" }))
      .catch(() => useBoard.setState({ status: "本機儲存失敗，請匯出 JSON" }));
  }, 400);
}
export const useBoard = create<State>((set, get) => ({
  board: createDemo(),
  ready: false,
  selected: null,
  tool: "select",
  team: "attack",
  agentKey: "Omen",
  abilitySlot: "Ability2",
  mode: "2d",
  status: "載入中",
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
  load(b) {
    try {
      const board = BoardSchema.parse(b);
      get().leave();
      set({ board, past: [], future: [], selected: null, mode: "2d" });
      save(board);
    } catch {
      set({ notice: "檔案不符合目前 Ascent 地圖版本或資料格式" });
    }
  },
  join(input) {
    const code = input.trim();
    if (!/^\d{6}$/.test(code)) {
      set({ notice: "請輸入 6 碼數字房號" });
      return;
    }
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
    ws.onmessage = (ev) => {
      if (socket !== ws) return;
      const m = JSON.parse(ev.data);
      if (m.type === "snapshot") {
        const board = BoardSchema.parse(m.board);
        set({ board, connected: true, peers: m.peers, notice: "" });
        save(board);
      }
      if (m.type === "error") {
        if (m.board) set({ board: BoardSchema.parse(m.board) });
        set({ notice: m.message });
      }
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
async function restoreDraft() {
  let draft: unknown,
    available = true;
  try {
    draft = await (await database).get("plans", "draft");
  } catch {
    available = false;
  }
  try {
    const recovery = localStorage.getItem("tactical-lab-recovery");
    if (recovery) draft = BoardSchema.parse(JSON.parse(recovery));
  } catch {
    /* Ignore invalid recovery data; keep the validated primary draft. */
  }
  const parsed = BoardSchema.safeParse(draft);
  useBoard.setState({
    ...(parsed.success ? { board: parsed.data } : {}),
    ready: true,
    status: available
      ? "已儲存於此瀏覽器"
      : "本機資料庫不可用，請匯出 JSON 備份",
  });
}
void restoreDraft();
export async function saveNamed() {
  const b = useBoard.getState().board;
  await (
    await database
  ).put("plans", { ...b, id: crypto.randomUUID() }, "saved:" + Date.now());
}
export async function listSaved(): Promise<Board[]> {
  const db = await database;
  const keys = await db.getAllKeys("plans");
  const list = await Promise.all(
    keys
      .filter((k) => String(k).startsWith("saved:"))
      .map((k) => db.get("plans", k)),
  );
  return list.reverse();
}
