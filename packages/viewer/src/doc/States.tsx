import type { StateEdge } from "@shinaps/devview-schema";
import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import { aimOptions, type Aim } from "../lib/fit";
import { FONT, rem, textWidth } from "../lib/measure";
import { useFitLayout, ZoomPane } from "../components/ZoomPane";

const elk = new ELK();
const NODE_H = rem(2.5);
const PAD_X = rem(2);
const LABEL_H = rem(1.25);

type Pt = { x: number; y: number };
type Laid = {
  width: number;
  height: number;
  nodes: { id: string; x: number; y: number; w: number }[];
  edges: {
    pts: Pt[];
    label?: { text: string; x: number; y: number; w: number };
  }[];
};

async function layout(edges: StateEdge[], aim: Aim): Promise<Laid> {
  const names = [...new Set(edges.flatMap((e) => [e.from, e.to]))];
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      ...aimOptions(aim, Math.max(...names.map((n) => textWidth(n, FONT.sm, 600) + PAD_X)), rem(1.75)),
      "elk.edgeRouting": "SPLINES",
      "elk.layered.spacing.nodeNodeBetweenLayers": String(rem(4.5)),
      "elk.spacing.nodeNode": String(rem(1.75)),
      "elk.spacing.edgeLabel": "4",
      "elk.edgeLabels.inline": "true",
      "elk.padding": `[top=${rem(0.75)},left=${rem(0.75)},bottom=${rem(0.75)},right=${rem(0.75)}]`,
    },
    children: names.map((n) => ({
      id: n,
      width: textWidth(n, FONT.sm, 600) + PAD_X,
      height: NODE_H,
    })),
    edges: edges.map((e, i) => ({
      id: `e${i}`,
      sources: [e.from],
      targets: [e.to],
      labels: e.label
        ? [
            {
              text: e.label,
              width: textWidth(e.label, FONT.fine, 500) + rem(0.75),
              height: LABEL_H,
            },
          ]
        : [],
    })),
  };
  const out = await elk.layout(graph);
  return {
    width: out.width ?? 0,
    height: out.height ?? 0,
    nodes: (out.children ?? []).map((n) => ({
      id: n.id,
      x: n.x ?? 0,
      y: n.y ?? 0,
      w: n.width ?? 0,
    })),
    edges: (out.edges ?? []).map((e) => {
      const s = e.sections?.[0];
      const pts = s ? [s.startPoint, ...(s.bendPoints ?? []), s.endPoint] : [];
      const l = e.labels?.[0];
      return {
        pts,
        label: l?.text
          ? { text: l.text, x: l.x ?? 0, y: l.y ?? 0, w: l.width ?? 0 }
          : undefined,
      };
    }),
  };
}

/** ELK の SPLINES の点列(始点・制御点の組・終点)を、3次ベジェの path にする。組にならない点列は折れ線で結ぶ */
function pathOf(pts: Pt[]) {
  if (pts.length < 2) return "";
  const [a, ...rest] = pts;
  if (rest.length % 3 === 0) {
    let d = `M${a.x},${a.y}`;
    for (let i = 0; i < rest.length; i += 3)
      d += ` C${rest[i].x},${rest[i].y} ${rest[i + 1].x},${rest[i + 1].y} ${rest[i + 2].x},${rest[i + 2].y}`;
    return d;
  }
  return `M${pts.map((p) => `${p.x},${p.y}`).join(" L")}`;
}

/**
 * 状態遷移図(```states)。状態を箱、きっかけを矢印のラベルにして左から右へ並べる。
 * 画面の状態・ジョブの状態・データの状態のように、「どの状態から何をするとどこへ行くか」を一目で見せる
 */
export function StateDiagram({ edges }: { edges: StateEdge[] }) {
  // edges は描くたびに新しい配列になるので、中身で比べる
  const { ref, laid, onMove } = useFitLayout(JSON.stringify(edges), (aim) =>
    layout(edges, aim),
  );
  if (!laid)
    return (
      <div ref={ref} className="h-40 rounded-xl border border-line bg-panel" />
    );
  return (
    <div ref={ref}>
      <ZoomPane
        width={laid.width}
        height={laid.height}
        label="状態遷移図"
        onMove={onMove}
      >
        <svg
          role="img"
          aria-label={edges
            .map(
              (e) => `${e.from} から ${e.to}${e.label ? `(${e.label})` : ""}`,
            )
            .join("、")}
          width={laid.width}
          height={laid.height}
          className="block max-w-none"
        >
          <defs>
            <marker
              id="state-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" className="fill-muted-foreground" />
            </marker>
          </defs>
          {laid.edges.map((e, i) => (
            <path
              key={i}
              d={pathOf(e.pts)}
              fill="none"
              className="stroke-muted-foreground"
              strokeWidth={1.5}
              markerEnd="url(#state-arrow)"
            />
          ))}
          {laid.edges.map(
            (e, i) =>
              e.label && (
                <g key={i}>
                  <rect
                    x={e.label.x}
                    y={e.label.y}
                    width={e.label.w}
                    height={LABEL_H}
                    rx={4}
                    className="fill-panel stroke-line"
                  />
                  <text
                    x={e.label.x + e.label.w / 2}
                    y={e.label.y + LABEL_H / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-muted-foreground text-fine font-medium"
                  >
                    {e.label.text}
                  </text>
                </g>
              ),
          )}
          {laid.nodes.map((n) => (
            <g key={n.id}>
              <rect
                x={n.x}
                y={n.y}
                width={n.w}
                height={NODE_H}
                rx={NODE_H / 2}
                className="fill-raised stroke-line-2"
                strokeWidth={1.25}
              />
              <text
                x={n.x + n.w / 2}
                y={n.y + NODE_H / 2}
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-ink text-sm font-semibold"
              >
                {n.id}
              </text>
            </g>
          ))}
        </svg>
      </ZoomPane>
    </div>
  );
}
