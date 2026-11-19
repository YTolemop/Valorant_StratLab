import { useState, type RefObject } from "react";
import {
  MousePointer2,
  MoveUpRight,
  Pencil,
  Users,
  Trash2,
  Search,
  Eraser,
} from "lucide-react";
import { useBoard } from "./store";
import {
  abilityStock,
  findTeamAgent,
  TEAM_LIMIT,
  teamSize,
  type Tool,
} from "./domain";
import { abilityDefinition, slotKeys, tacticalAbilities } from "./abilities";
import agents from "./agents.json";
const roles: Record<string, string> = {
  Controller: "控場",
  Initiator: "先鋒",
  Duelist: "決鬥",
  Sentinel: "守衛",
};
const tools: [Tool, string, typeof Users][] = [
  ["select", "選取", MousePointer2],
  ["arrow", "路線", MoveUpRight],
  ["pen", "畫筆", Pencil],
];
export function PlannerSidebar({
  onClear,
  onDelete,
  trash,
}: {
  onClear: () => void;
  onDelete: () => void;
  trash: RefObject<HTMLButtonElement | null>;
}) {
  const s = useBoard();
  const count = teamSize(s.board.objects, s.team);
  const teamName = s.team === "attack" ? "進攻方" : "防守方";
  return (
    <aside className="left-sidebar compact-rail">
      <div className="team-switch" aria-label="放置陣營">
        <button
          title="放置進攻方物件"
          className={s.team === "attack" ? "attack active" : ""}
          onClick={() => s.set({ team: "attack" })}
        >
          <i />
          進攻
        </button>
        <button
          title="放置防守方物件"
          className={s.team === "defense" ? "defense active" : ""}
          onClick={() => s.set({ team: "defense" })}
        >
          <i />
          防守
        </button>
      </div>
      <div
        className="team-count"
        aria-label={`${teamName} ${count} 位特務，上限 ${TEAM_LIMIT}`}
      >
        <strong>
          {count} / {TEAM_LIMIT}
        </strong>{" "}
        {teamName}特務
      </div>
      <div className="tools drawing-tools">
        {tools.map(([key, label, Icon]) => (
          <button
            title={label}
            key={key}
            className={s.tool === key ? "active" : ""}
            onClick={() => s.set({ tool: key, mode: "2d" })}
          >
            <Icon size={19} />
            <span>{label}</span>
          </button>
        ))}
        <button
          title="清除地圖上的所有物件"
          onClick={onClear}
          disabled={!s.board.objects.length || (!!s.room && !s.connected)}
        >
          <Eraser size={19} />
          <span>清除</span>
        </button>
      </div>
      <div className="sidebar-bottom">
        <button
          className="trash-target"
          ref={trash}
          title="拖曳地圖物件到此處，或先選取物件再按垃圾桶"
          onClick={onDelete}
        >
          <Trash2 size={19} />
          <span>垃圾桶</span>
        </button>
      </div>
    </aside>
  );
}
export function AgentDock() {
  const s = useBoard(),
    [search, setSearch] = useState(""),
    [role, setRole] = useState(""),
    active = agents.find((a) => a.key === s.agentKey) ?? agents[0];
  const full = teamSize(s.board.objects, s.team) >= TEAM_LIMIT;
  const placed = !!findTeamAgent(s.board.objects, active.key, s.team);
  const listed = agents.filter(
    (agent) =>
      (!role || agent.role === role) &&
      (agent.name + agent.key)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const drag = (e: React.DragEvent, kind: string, slot?: string) => {
    e.dataTransfer.setData(
      "application/tactical-object",
      JSON.stringify({ kind, agentKey: active.key, slot }),
    );
    e.dataTransfer.effectAllowed = "copy";
  };
  return (
    <section className="agent-dock">
      <div className="roster-head">
        <h2>特務</h2>
        <label className="roster-search">
          <Search size={16} />
          <input
            aria-label="搜尋特務"
            placeholder="搜尋特務"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="roster-filters" aria-label="依定位篩選特務">
        {Object.entries({ "": "全部", ...roles }).map(([value, label]) => (
          <button
            key={value}
            aria-pressed={role === value}
            onClick={() => setRole(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="agent-grid">
        {listed.map((a) => {
          const existing = findTeamAgent(s.board.objects, a.key, s.team);
          return (
            <button
              key={a.key}
              aria-label={`特務 ${a.key}`}
              aria-pressed={a.key === active.key}
              title={`${a.name} / ${a.key}`}
              draggable={!full && !existing}
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  "application/tactical-object",
                  JSON.stringify({ kind: "agent", agentKey: a.key }),
                );
                e.dataTransfer.effectAllowed = "copy";
              }}
              className={a.key === active.key ? "chosen" : ""}
              onClick={() =>
                s.set({
                  agentKey: a.key,
                  selected: existing?.id ?? null,
                  tool: "select",
                })
              }
            >
              <img src={a.icon} alt="" draggable={false} />
              <span>{a.name}</span>
              {existing && <i aria-label="已上場" />}
            </button>
          );
        })}
        {!listed.length && <p className="roster-empty">找不到符合條件的特務</p>}
      </div>
      <div className="agent-selection">
        <div className="active-agent">
          <img src={active.icon} alt="" />
          <div>
            <strong>{active.name}</strong>
            <span>
              {active.key} · {roles[active.role] ?? active.role}
            </span>
          </div>
        </div>
        <button
          className={"place-agent " + (s.tool === "agent" ? "armed" : "")}
          disabled={full || placed}
          title={
            placed
              ? "這位特務已在本方場上"
              : full
                ? "本方特務已滿五位"
                : undefined
          }
          draggable={!full && !placed}
          onDragStart={(e) => drag(e, "agent")}
          onClick={() => s.set({ tool: "agent", mode: "2d" })}
        >
          <Users size={22} />
          <span>{placed ? "已上場" : full ? "本方已滿" : "放置特務"}</span>
        </button>
      </div>
      <div className="ability-rack">
        {[...tacticalAbilities(active.key)]
          .sort(
            (a, b) =>
              "CQEXFV".indexOf(slotKeys[a.slot]) -
              "CQEXFV".indexOf(slotKeys[b.slot]),
          )
          .map((a) => {
            const d = abilityDefinition(active.key, a.slot)!;
            const { max, remaining, shared } = abilityStock(
              s.board.objects,
              active.key,
              a.slot,
              s.team,
            );
            const count = `剩餘 ${remaining}／${max}`;
            const sharedDetail = shared
              ? `\n共用${shared.label}：剩餘 ${Math.max(0, shared.max - shared.used)}／${shared.max}`
              : "";
            const castDetail = d.castRange
              ? `\n最遠施放 ${d.castRange} 公尺`
              : "";
            const lengthDetail = d.maxLength
              ? `\n最長 ${d.maxLength} 公尺`
              : "";
            return (
              <button
                key={a.slot}
                disabled={remaining === 0}
                draggable={remaining > 0}
                onDragStart={(e) => drag(e, "ability", a.slot)}
                className={
                  "ability-button " +
                  (s.tool === "ability" && s.abilitySlot === a.slot
                    ? "armed"
                    : "")
                }
                title={`${a.name} · ${count}${sharedDetail}${castDetail}${lengthDetail}\n${a.description}`}
                onClick={() =>
                  s.set({ abilitySlot: a.slot, tool: "ability", mode: "2d" })
                }
                aria-label={`${active.key} ${a.name} · ${count}`}
              >
                <kbd>{d.key}</kbd>
                <img src={a.icon} alt="" />
                <span>{a.name}</span>
                <small className="ability-count" aria-hidden="true">
                  {remaining}/{max}
                </small>
              </button>
            );
          })}
      </div>
    </section>
  );
}
export function ArmedHint() {
  const s = useBoard(),
    a = agents.find((a) => a.key === s.agentKey),
    d =
      s.tool === "ability"
        ? abilityDefinition(s.agentKey, s.abilitySlot)
        : undefined;
  if (s.tool !== "agent" && !d) return null;
  return (
    <div className="armed-hint" style={{ borderColor: d?.color }}>
      <img src={d?.icon ?? a?.icon} />
      <span>
        <strong>{d ? `${a?.name} · ${d.name}` : `放置 ${a?.name}`}</strong>
        <small>
          {d
            ? "點地圖放置 · Shift 連續放置 · Esc 取消"
            : "點地圖放置 · Esc 取消"}
        </small>
      </span>
      <button onClick={() => s.set({ tool: "select" })}>×</button>
    </div>
  );
}
