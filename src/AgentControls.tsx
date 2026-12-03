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
import englishDescriptions from "./ability-descriptions-en.json";
import { useLocale } from "./locale";
const descriptions: Record<
  string,
  Record<string, string>
> = englishDescriptions;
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
  const { t } = useLocale();
  const s = useBoard();
  const count = teamSize(s.board.objects, s.team);
  const teamName = t(s.team === "attack" ? "進攻方" : "防守方");
  return (
    <aside className="left-sidebar compact-rail">
      <div className="team-switch" aria-label={t("放置陣營")}>
        <button
          title={t("放置進攻方物件")}
          className={s.team === "attack" ? "attack active" : ""}
          onClick={() => s.set({ team: "attack" })}
        >
          <i />
          {t("進攻")}
        </button>
        <button
          title={t("放置防守方物件")}
          className={s.team === "defense" ? "defense active" : ""}
          onClick={() => s.set({ team: "defense" })}
        >
          <i />
          {t("防守")}
        </button>
      </div>
      <div
        className="team-count"
        aria-label={t("{team} {count} 位特務，上限 {limit}", {
          team: teamName,
          count,
          limit: TEAM_LIMIT,
        })}
      >
        <strong>
          {count} / {TEAM_LIMIT}
        </strong>{" "}
        {t("{team}特務", { team: teamName })}
      </div>
      <div className="tools drawing-tools">
        {tools.map(([key, label, Icon]) => (
          <button
            title={t(label)}
            key={key}
            className={s.tool === key ? "active" : ""}
            onClick={() => s.set({ tool: key, mode: "2d" })}
          >
            <Icon size={19} />
            <span>{t(label)}</span>
          </button>
        ))}
        <button
          title={t("清除地圖上的所有物件")}
          onClick={onClear}
          disabled={!s.board.objects.length || (!!s.room && !s.connected)}
        >
          <Eraser size={19} />
          <span>{t("清除")}</span>
        </button>
      </div>
      <div className="sidebar-bottom">
        <button
          className="trash-target"
          ref={trash}
          title={t("拖曳地圖物件到此處，或先選取物件再按垃圾桶")}
          onClick={onDelete}
        >
          <Trash2 size={19} />
          <span>{t("垃圾桶")}</span>
        </button>
      </div>
    </aside>
  );
}
export function AgentDock() {
  const { language, t } = useLocale();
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
        <h2>{t("特務")}</h2>
        <label className="roster-search">
          <Search size={16} />
          <input
            aria-label={t("搜尋特務")}
            placeholder={t("搜尋特務")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="roster-filters" aria-label={t("依定位篩選特務")}>
        {Object.entries({ "": "全部", ...roles }).map(([value, label]) => (
          <button
            key={value}
            aria-pressed={role === value}
            onClick={() => setRole(value)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="agent-grid">
        {listed.map((a) => {
          const existing = findTeamAgent(s.board.objects, a.key, s.team);
          return (
            <button
              key={a.key}
              aria-label={t("特務 {name}", {
                name: language === "en" ? a.key : a.name,
              })}
              aria-pressed={a.key === active.key}
              title={language === "en" ? a.key : `${a.name} / ${a.key}`}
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
              <span>{language === "en" ? a.key : a.name}</span>
              {existing && <i aria-label={t("已上場")} />}
            </button>
          );
        })}
        {!listed.length && (
          <p className="roster-empty">{t("找不到符合條件的特務")}</p>
        )}
      </div>
      <div className="agent-selection">
        <div className="active-agent">
          <img src={active.icon} alt="" />
          <div>
            <strong>{language === "en" ? active.key : active.name}</strong>
            <span>{t(roles[active.role] ?? active.role)}</span>
          </div>
        </div>
        <button
          className={"place-agent " + (s.tool === "agent" ? "armed" : "")}
          disabled={full || placed}
          title={
            placed
              ? t("這位特務已在本方場上")
              : full
                ? t("本方特務已滿五位")
                : undefined
          }
          draggable={!full && !placed}
          onDragStart={(e) => drag(e, "agent")}
          onClick={() => s.set({ tool: "agent", mode: "2d" })}
        >
          <Users size={22} />
          <span>
            {placed ? t("已上場") : full ? t("本方已滿") : t("放置特務")}
          </span>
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
            const count = t("剩餘 {remaining}／{max}", { remaining, max });
            const name = language === "en" ? a.englishName : a.name;
            const description =
              language === "en"
                ? descriptions[active.key]?.[a.slot]
                : a.description;
            const sharedDetail = shared
              ? "\n" +
                t("共用{label}：剩餘 {remaining}／{max}", {
                  label: t(shared.label),
                  remaining: Math.max(0, shared.max - shared.used),
                  max: shared.max,
                })
              : "";
            const castDetail = d.castRange
              ? "\n" + t("最遠施放 {range} 公尺", { range: d.castRange })
              : "";
            const lengthDetail = d.maxLength
              ? "\n" + t("最長 {length} 公尺", { length: d.maxLength })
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
                title={`${name} · ${count}${sharedDetail}${castDetail}${lengthDetail}\n${description ?? ""}`}
                onClick={() =>
                  s.set({ abilitySlot: a.slot, tool: "ability", mode: "2d" })
                }
                aria-label={`${language === "en" ? active.key : active.name} ${name} · ${count}`}
              >
                <kbd>{d.key}</kbd>
                <img src={a.icon} alt="" />
                <span>{name}</span>
                <span className="ability-count" aria-hidden="true">
                  {remaining}/{max}
                </span>
              </button>
            );
          })}
      </div>
    </section>
  );
}
export function ArmedHint() {
  const { language, t } = useLocale();
  const s = useBoard(),
    a = agents.find((a) => a.key === s.agentKey),
    d =
      s.tool === "ability"
        ? abilityDefinition(s.agentKey, s.abilitySlot)
        : undefined;
  if (s.tool !== "agent" && !d) return null;
  const name = (language === "en" ? a?.key : a?.name) ?? s.agentKey;
  return (
    <div className="armed-hint" style={{ borderColor: d?.color }}>
      <img src={d?.icon ?? a?.icon} />
      <span>
        <strong>
          {d
            ? `${name} · ${language === "en" ? d.englishName : d.name}`
            : t("放置 {name}", { name })}
        </strong>
        <span className="hint-instructions">
          {d
            ? t("點地圖放置 · Shift 連續放置 · Esc 取消")
            : t("點地圖放置 · Esc 取消")}
        </span>
      </span>
      <button onClick={() => s.set({ tool: "select" })}>×</button>
    </div>
  );
}
