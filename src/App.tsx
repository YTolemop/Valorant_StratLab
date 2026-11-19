import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Undo2,
  Redo2,
  Download,
  Upload,
  Save,
  Eye,
  Plus,
  FolderOpen,
  X,
  Radio,
} from "lucide-react";
import { useBoard, saveNamed, listSaved } from "./store";
import { abilityStock, createDemo, toWorld, type Board } from "./domain";
import BoardCanvas from "./BoardCanvas";
import { agentGround } from "./placement";
import { PlannerSidebar, AgentDock, ArmedHint } from "./AgentControls";
import { slotKeys, utilityCategory } from "./abilities";
import PovBoundary from "./PovBoundary";
const Viewer3D = lazy(() => import("./Viewer3D"));
export default function App() {
  const s = useBoard(),
    [modal, setModal] = useState<"room" | "files" | "new" | "clear" | null>(
      null,
    ),
    [roomInput, setRoomInput] = useState(""),
    [saved, setSaved] = useState<Board[]>([]),
    [savingNew, setSavingNew] = useState(false),
    file = useRef<HTMLInputElement>(null),
    trash = useRef<HTMLButtonElement>(null);
  const selected = s.board.objects.find((o) => o.id === s.selected),
    agent = selected?.kind === "agent" ? selected : undefined;
  const world = agent ? toWorld(agent.u, agent.v) : null;
  const standingGround =
    agent && world ? agentGround(world.x, world.z, agent.surfaceY) : null;
  const validAgent = !!agent && standingGround !== null;
  const remove = () => {
    if (selected && s.run([{ type: "remove", id: selected.id }])) {
      s.set({ selected: null, mode: "2d" });
    }
  };
  const exportFile = () => {
    const blob = new Blob([JSON.stringify(s.board, null, 2)], {
        type: "application/json",
      }),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = s.board.name + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const saveToBrowser = () =>
    saveNamed()
      .then(() => s.set({ notice: "已另存至此瀏覽器的戰術清單" }))
      .catch(() => s.set({ notice: "儲存失敗，請下載 JSON 備份" }));
  const openFiles = async () => {
    setModal("files");
    try {
      setSaved(await listSaved());
    } catch {
      s.set({ notice: "無法讀取瀏覽器的戰術清單" });
    }
  };
  const newBoard = () => {
    s.load({ ...createDemo(), name: "未命名戰術", objects: [] });
    s.set({ tool: "select", team: "attack" });
    setModal(null);
  };
  const saveAndNew = async () => {
    setSavingNew(true);
    try {
      await saveNamed();
      newBoard();
    } catch {
      s.set({ notice: "儲存失敗，請先下載 JSON 備份" });
    } finally {
      setSavingNew(false);
    }
  };
  useEffect(() => {
    if (s.mode === "3d" && !validAgent) s.set({ mode: "2d" });
  }, [s.mode, agent?.id, validAgent]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (modal) {
        if (e.key === "Escape" && !savingNew) setModal(null);
        return;
      }
      if ((e.target as HTMLElement).closest("input,textarea,select")) return;
      if (!e.ctrlKey && !e.metaKey && s.mode === "2d") {
        const slot = Object.entries(slotKeys).find(
          ([, k]) => k.toLowerCase() === e.key.toLowerCase(),
        )?.[0];
        if (slot && utilityCategory(s.agentKey, slot)) {
          if (abilityStock(s.board.objects, s.agentKey, slot, s.team).remaining)
            s.set({ tool: "ability", abilitySlot: slot });
          else s.set({ tool: "select", notice: "這項技能已經用完" });
        } else if (e.key === "v") s.set({ tool: "select" });
      }
      if (e.key === "Escape") s.set({ mode: "2d", tool: "select" });
      if (e.key === "Delete" || e.key === "Backspace") remove();
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "z") {
          e.preventDefault();
          e.shiftKey ? s.redo() : s.undo();
        }
        if (e.key === "y") {
          e.preventDefault();
          s.redo();
        }
        if (e.key === "s") {
          e.preventDefault();
          void saveToBrowser();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  async function createRoom() {
    try {
      const r = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(s.board),
      });
      if (!r.ok) throw Error();
      const { code } = await r.json();
      s.join(code);
      setModal(null);
    } catch {
      s.set({ notice: "建立房間失敗，請確認本機服務仍在執行" });
    }
  }
  if (!s.ready) return <div className="boot">正在開啟戰術工作室…</div>;
  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="brand-mark">T</span>
          <div>
            TACTICAL<span>LAB / 戰術工作室</span>
          </div>
        </div>
        <div className="header-divider" />
        <div className="map-name">
          ASCENT <span>義境</span>
        </div>
        <input
          className="board-title"
          aria-label="戰術名稱"
          value={s.board.name}
          onChange={(e) => {
            if (e.target.value.trim())
              s.run([{ type: "rename", name: e.target.value.slice(0, 80) }]);
          }}
        />
        <div className="header-actions">
          <button className="new-plan-button" onClick={() => setModal("new")}>
            <Plus size={16} />
            新增空白戰術
          </button>
          <button onClick={openFiles}>
            <FolderOpen size={16} />
            戰術檔案
          </button>
          <button className="room-button" onClick={() => setModal("room")}>
            <Radio size={16} />
            {s.room ? `${s.room} · ${s.peers} 人` : "房號共編"}
            {s.room && <i className={s.connected ? "online" : "offline"} />}
          </button>
        </div>
      </header>
      <div className="workspace">
        <PlannerSidebar
          onClear={() => setModal("clear")}
          onDelete={remove}
          trash={trash}
        />
        <main>
          <div className="editor-toolbar">
            <div className="view-tabs">
              <button
                className={s.mode === "2d" ? "active" : ""}
                onClick={() => s.set({ mode: "2d" })}
              >
                2D 戰術布置
              </button>
              <button
                disabled={!validAgent}
                className={s.mode === "3d" ? "active" : ""}
                onClick={() => s.set({ mode: "3d" })}
              >
                <Eye size={15} />
                3D 人物 POV
              </button>
            </div>
            <div className="toolbar-actions">
              <button
                title={s.room ? "共編時暫不提供復原" : "復原 Ctrl+Z"}
                aria-label="復原"
                disabled={!s.past.length || !!s.room}
                onClick={s.undo}
              >
                <Undo2 size={17} />
              </button>
              <button
                aria-label="重做"
                disabled={!s.future.length || !!s.room}
                onClick={s.redo}
              >
                <Redo2 size={17} />
              </button>
            </div>
          </div>
          <div
            className={
              "editor-content " + (s.mode === "2d" ? "planning-layout" : "")
            }
          >
            <div
              className="board-layer"
              style={{ display: s.mode === "3d" && agent ? "none" : "flex" }}
            >
              <BoardCanvas trash={trash} />
              <ArmedHint />
            </div>
            {s.mode === "2d" && <AgentDock />}
            {s.mode === "3d" && agent && (
              <PovBoundary>
                <Suspense fallback={<div className="boot">準備 POV…</div>}>
                  <Viewer3D agent={agent} board={s.board} />
                </Suspense>
              </PovBoundary>
            )}
          </div>
          <footer>
            <span>
              <i className="live-dot" />
              {s.status}
            </span>
            <span>
              {s.board.objects.length} 個物件 <b>·</b>{" "}
              {s.room
                ? s.connected
                  ? "共編連線中"
                  : "共編已離線"
                : "私人本機戰術"}
            </span>
          </footer>
        </main>
      </div>
      {s.notice && (
        <div className="toast" role="status">
          {s.notice}
          <button aria-label="關閉提示" onClick={() => s.set({ notice: "" })}>
            <X size={16} />
          </button>
        </div>
      )}
      <input
        hidden
        ref={file}
        type="file"
        accept=".json,application/json"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            if (f.size > 1024 * 1024) throw Error();
            s.load(JSON.parse(await f.text()));
            setModal(null);
          } catch {
            s.set({ notice: "無法匯入，請選擇小於 1 MB 的戰術 JSON" });
          }
          e.target.value = "";
        }}
      />
      {modal && (
        <div className="modal-backdrop">
          <section className="modal" role="dialog" aria-modal="true">
            <button
              className="close"
              aria-label="關閉視窗"
              disabled={savingNew}
              onClick={() => setModal(null)}
            >
              <X size={20} />
            </button>
            {modal === "room" ? (
              <>
                <span className="eyebrow">PLAN TOGETHER</span>
                <h2>一起布置同一套戰術</h2>
                <p>
                  持有房號的人都能編輯。每人的 3D
                  環視獨立操作，人物位置與道具則即時同步。
                </p>
                {s.room ? (
                  <div className="room-current">
                    <strong>{s.room}</strong>
                    <span>
                      {s.connected ? "已連線" : "已離線"} · {s.peers} 人
                    </span>
                    <button
                      onClick={() => {
                        s.join(s.room);
                        setModal(null);
                      }}
                    >
                      重新加入
                    </button>
                    <button
                      onClick={() => {
                        s.leave();
                        setModal(null);
                      }}
                    >
                      離開並保留本機副本
                    </button>
                  </div>
                ) : (
                  <button className="primary" onClick={createRoom}>
                    用目前戰術建立房間
                  </button>
                )}
                <div className="or">或加入現有房間</div>
                <div className="join-row">
                  <input
                    placeholder="6 碼房號"
                    aria-label="房號"
                    inputMode="numeric"
                    value={roomInput}
                    maxLength={6}
                    onChange={(e) =>
                      setRoomInput(
                        e.target.value.replace(/\D/g, "").slice(0, 6),
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && roomInput.length === 6) {
                        s.join(roomInput);
                        setModal(null);
                      }
                    }}
                  />
                  <button
                    disabled={roomInput.length !== 6}
                    onClick={() => {
                      s.join(roomInput);
                      setModal(null);
                    }}
                  >
                    加入
                  </button>
                </div>
                <p className="muted">
                  目前由這台電腦提供共編服務。同一網路的夥伴需連到本機區網位址；尚未部署至公開網路。
                </p>
              </>
            ) : modal === "new" ? (
              <>
                <h2>新增空白戰術</h2>
                <p>要先另存目前的戰術嗎？目前畫面會切換到新的空白戰術。</p>
                <div className="dialog-actions">
                  <button disabled={savingNew} onClick={() => setModal(null)}>
                    取消
                  </button>
                  <button disabled={savingNew} onClick={newBoard}>
                    直接新增
                  </button>
                  <button
                    className="primary"
                    disabled={savingNew}
                    onClick={saveAndNew}
                  >
                    {savingNew ? "儲存中…" : "儲存後新增"}
                  </button>
                </div>
              </>
            ) : modal === "clear" ? (
              <>
                <h2>清除地圖物件</h2>
                <p>
                  {s.room
                    ? "這會清除房間內雙方的所有地圖物件。"
                    : "這會清除雙方的角色、技能、路線、畫筆和註記，可用復原取回。"}
                </p>
                <div className="dialog-actions">
                  <button onClick={() => setModal(null)}>取消</button>
                  <button
                    className="danger"
                    onClick={() => {
                      s.run([{ type: "clear" }]);
                      s.set({ selected: null, tool: "select", mode: "2d" });
                      setModal(null);
                    }}
                  >
                    清除全部
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>戰術檔案</h2>
                <p>
                  另存會把一份戰術留在這個瀏覽器。JSON
                  檔案可備份、分享或在另一台電腦開啟。
                </p>
                <div className="file-actions">
                  <button
                    className="primary"
                    onClick={() => void saveToBrowser().then(openFiles)}
                  >
                    <Save size={17} /> 另存到瀏覽器
                  </button>
                  <button onClick={() => file.current?.click()}>
                    <Upload size={17} /> 匯入 JSON
                  </button>
                  <button onClick={exportFile}>
                    <Download size={17} /> 下載 JSON
                  </button>
                </div>
                <h3>已另存的戰術</h3>
                {saved.length ? (
                  saved.map((b, i) => (
                    <button
                      className="saved-row"
                      key={i}
                      onClick={() => {
                        s.load(b);
                        setModal(null);
                      }}
                    >
                      <FolderOpen size={18} />
                      <span>{b.name}</span>
                      <small>{b.objects.length} 個物件</small>
                    </button>
                  ))
                ) : (
                  <div className="empty-selection">尚無另存的戰術。</div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
